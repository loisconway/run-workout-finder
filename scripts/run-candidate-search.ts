/**
 * Dev tool: run candidate search against the real-neighbourhood fixture,
 * enrich with elevation from the fixture grid, and emit a diagnostic for
 * comparing candidates across every analysis metric.
 *
 *   npm run dev:candidates                 # 800 m interval search
 *   npm run dev:candidates -- --target 400 --type loop
 *
 * Outputs (git-ignored, in .dev-output/):
 *   candidates.geojson   FeatureCollection — open in geojson.io / QGIS / GitHub
 *   candidates.csv       one row per candidate, every metric
 *   viewer.html          self-contained Leaflet map
 *
 * Dev-only. Never imported by the app. Anchor = the developer test location.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ElevationGrid,
  GreenSpace,
  LatLng,
  RouteCandidate,
  SpatialRequirements,
  StepTarget,
} from "@/core";
import { sessionUnitMeters } from "@/core";
import { greenSpaceDesirability } from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";
import { findCandidatesDetailed } from "@/analysis/candidates";
import { profileFromGrid } from "@/analysis/elevation/grid";
import { translateWorkout } from "@/recommend/requirements";
import { parseWorkout } from "@/workout/parse-structured";
import { SCORING_DIMENSIONS } from "@/recommend/scoring/dimensions";
import {
  loadDevNetwork,
  loadDevElevationGrid,
  DEV_LOCATION,
  requireDevFixture,
} from "../test/fixtures/real/load";

requireDevFixture();

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".dev-output");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

/** Parse `--recovery 60s` / `--recovery 200m` into a StepTarget. Default 60 s. */
function parseRecoveryArg(raw: string | undefined): StepTarget {
  const s = raw ?? "60s";
  const m = s.match(/^(\d+)\s*(s|m)$/);
  if (!m) throw new Error(`--recovery must be like "60s" or "200m", got "${s}"`);
  const n = Number(m[1]);
  return m[2] === "s"
    ? { mode: "time", durationSeconds: n }
    : { mode: "distance", distanceMeters: n };
}

function buildRequirements(targetMeters: number, recovery: StepTarget): SpatialRequirements {
  const parsed = parseWorkout({
    source: "structured",
    steps: [
      { kind: "warmup", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
      {
        kind: "interval",
        target: { mode: "distance", distanceMeters: targetMeters },
        repeat: 5,
        recovery: { target: recovery },
      },
      { kind: "cooldown", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.error.message);
  const anchor: LatLng = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };
  const spatial = translateWorkout(parsed.value, { anchor });
  if (!spatial.primarySegment) throw new Error("no primary segment produced");
  return spatial;
}

interface Row {
  c: RouteCandidate;
  grade: number;
  gradeBand: string;
  gradeUncertainty: number;
  netGradePercent: number;
  elevQuality: string;
  gainMeters: number;
}

function enrich(c: RouteCandidate, grid: ElevationGrid): Row {
  const profile = profileFromGrid(c.path, grid);
  const els = profile.elevationsMeters;
  const total = profile.distancesMeters[profile.distancesMeters.length - 1] ?? 0;
  const netGrade =
    els.length >= 2 && total > 0 ? ((els[els.length - 1]! - els[0]!) / total) * 100 : 0;
  return {
    c: { ...c, elevation: profile },
    grade: profile.gradient.avgAbsPercent,
    gradeBand: profile.gradient.band,
    gradeUncertainty: profile.gradient.uncertaintyPercent,
    netGradePercent: Math.round(netGrade * 10) / 10,
    elevQuality: profile.quality,
    gainMeters: profile.gainMeters,
  };
}

function greenLabel(c: RouteCandidate): string {
  if (!c.greenSpace) return "—";
  const pct = Math.round(c.greenSpace.coverage * 100);
  const name = c.greenSpace.name ?? `(unnamed ${c.greenSpace.kind})`;
  return `${name} · ${c.greenSpace.kind}/${greenSpaceDesirability(c.greenSpace.kind)} · ${pct}%`;
}

const FIELDS = [
  "rank",
  "type",
  "distanceMeters",
  "executionStrategy",
  "unitRepeats",
  "unitsPerRep",
  "partialMeters",
  "deviationMeters",
  "repetitionQuality",
  "longestUninterruptedMeters",
  "longestUninterruptedFraction",
  "interruptionCount",
  "meanUninterruptedMeters",
  "recoveryHeadroomMeters",
  "recoverySupport",
  "gradeAvgPercent",
  "gradeBand",
  "gradeUncertaintyPercent",
  "netGradePercent",
  "elevationGainMeters",
  "elevationQuality",
  "turns",
  "sharpTurns",
  "meanTurnSeverityDeg",
  "junctions",
  "roadCrossings",
  "sideJunctions",
  "mappedCrossings",
  "tightestFeatureSpacingMeters",
  "irregularity",
  "complexityScore",
  "greenSpaceKind",
  "greenSpaceDesirability",
  "greenSpaceCoverage",
  "trafficFree",
  "distanceFromAnchorMeters",
  "dataConfidence",
] as const;

/** Rough "how much rests on present vs missing data" for the diagnostic. */
function dataConfidence(r: Row): string {
  const c = r.c;
  const unknownSurface =
    c.osm.surfaces.length > 0 && c.osm.surfaces.every((s) => s === "unknown");
  const unknownTraffic =
    c.osm.traffic.length > 0 && c.osm.traffic.every((t) => t === "unknown");
  const misses =
    (unknownSurface ? 1 : 0) + (unknownTraffic ? 1 : 0) + (r.elevQuality !== "modelled" ? 1 : 0);
  return misses >= 2 ? "low" : misses === 1 ? "medium" : "high";
}

/**
 * DEFERRED signal (recovery_support dimension, weight 0). A loop is always fine
 * (jog on round). An open route needs headroom ≥ the recovery space; a segment
 * with a crossing right after the rep is "poor".
 */
function recoverySupport(c: RouteCandidate, needMeters: number): string {
  if (c.type === "loop") return "loop-ok";
  if (needMeters <= 0) return "n/a";
  // out-and-back / multi-lap executions build the recovery into the pattern
  // (jog easy on the line / between laps).
  if (c.execution.best.kind === "out_and_back" || c.execution.best.kind === "multi_lap") {
    return c.recoveryHeadroomMeters >= needMeters ? "cycle-ok" : "cycle-tight";
  }
  if (c.recoveryHeadroomMeters >= needMeters) return "ok";
  if (c.recoveryHeadroomMeters >= needMeters * 0.5) return "tight";
  return "poor";
}

function rowValues(
  r: Row,
  rank: number,
  recoveryNeed: number,
): Record<(typeof FIELDS)[number], string | number> {
  const { c } = r;
  const s = c.execution.best;
  return {
    rank,
    type: c.type,
    distanceMeters: Math.round(c.distanceMeters),
    executionStrategy: s.kind,
    unitRepeats: s.unitRepeats,
    unitsPerRep: c.execution.unitsPerRep,
    partialMeters: s.partialMeters,
    deviationMeters: s.deviationMeters,
    repetitionQuality: s.quality,
    longestUninterruptedMeters: c.interruption.longestUninterruptedMeters,
    longestUninterruptedFraction: c.interruption.longestUninterruptedFraction,
    interruptionCount: c.interruption.interruptionCount,
    meanUninterruptedMeters: c.interruption.meanUninterruptedMeters,
    recoveryHeadroomMeters: c.recoveryHeadroomMeters,
    recoverySupport: recoverySupport(c, recoveryNeed),
    gradeAvgPercent: r.grade,
    gradeBand: r.gradeBand,
    gradeUncertaintyPercent: r.gradeUncertainty,
    netGradePercent: r.netGradePercent,
    elevationGainMeters: r.gainMeters,
    elevationQuality: r.elevQuality,
    turns: c.complexity.turns,
    sharpTurns: c.complexity.sharpTurns,
    meanTurnSeverityDeg: c.complexity.meanTurnSeverityDeg,
    junctions: c.complexity.junctions,
    roadCrossings: c.roadCrossingCount,
    sideJunctions: c.sideJunctionCount,
    mappedCrossings: c.crossingCount,
    tightestFeatureSpacingMeters: c.complexity.tightestFeatureSpacingMeters,
    irregularity: c.complexity.irregularity,
    complexityScore: c.complexity.score,
    greenSpaceKind: c.greenSpace?.kind ?? "",
    greenSpaceDesirability: c.greenSpace ? greenSpaceDesirability(c.greenSpace.kind) : "",
    greenSpaceCoverage: c.greenSpace ? c.greenSpace.coverage : 0,
    trafficFree: c.trafficFree ? "yes" : "no",
    distanceFromAnchorMeters: c.distanceFromAnchorMeters,
    dataConfidence: dataConfidence(r),
  };
}

// --- outputs -------------------------------------------------------------

function toGeoJSON(rows: Row[], anchor: LatLng, greens: GreenSpace[], recoveryNeed: number) {
  const nearGreens = greens
    .filter(
      (g) =>
        g.bbox.south - 0.02 <= anchor.lat &&
        g.bbox.north + 0.02 >= anchor.lat &&
        g.bbox.west - 0.03 <= anchor.lng &&
        g.bbox.east + 0.03 >= anchor.lng,
    )
    .map((g) => ({
      type: "Feature" as const,
      properties: { role: "greenspace", name: g.name ?? "", kind: g.kind, access: g.access },
      geometry: {
        type: "Polygon" as const,
        coordinates: g.rings.map((ring) => [
          ...ring.map((p) => [p.lng, p.lat]),
          [ring[0]!.lng, ring[0]!.lat],
        ]),
      },
    }));

  return {
    type: "FeatureCollection" as const,
    features: [
      ...nearGreens,
      {
        type: "Feature" as const,
        properties: { role: "anchor", label: DEV_LOCATION.label },
        geometry: { type: "Point" as const, coordinates: [anchor.lng, anchor.lat] },
      },
      ...rows.map((r, i) => ({
        type: "Feature" as const,
        properties: { role: "candidate", ...rowValues(r, i + 1, recoveryNeed) },
        geometry: {
          type: "LineString" as const,
          coordinates: r.c.path.map((p) => [p.lng, p.lat]),
        },
      })),
    ],
  };
}

function toCsv(rows: Row[], recoveryNeed: number): string {
  const header = FIELDS.join(",");
  const lines = rows.map((r, i) => {
    const v = rowValues(r, i + 1, recoveryNeed);
    return FIELDS.map((f) => v[f]).join(",");
  });
  return [header, ...lines].join("\n") + "\n";
}

const TYPE_COLOURS: Record<string, string> = {
  straight: "#e6194B",
  out_and_back: "#3cb44b",
  loop: "#4363d8",
};

function viewerHtml(geojson: unknown, anchor: LatLng): string {
  return `<!doctype html>
<html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Candidate diagnostics — ${DEV_LOCATION.label}</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html,body,#map{height:100%;margin:0}
  .legend{background:#fff;padding:8px 10px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.3);border-radius:4px}
  .leaflet-popup-content{font:12px/1.5 system-ui,sans-serif}
  .leaflet-popup-content table{border-collapse:collapse}
  .leaflet-popup-content td{padding:1px 6px 1px 0}
  .leaflet-popup-content td:first-child{color:#666}
</style></head><body><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var DATA=${JSON.stringify(geojson)},COLOURS=${JSON.stringify(TYPE_COLOURS)};
  var map=L.map('map').setView([${anchor.lat},${anchor.lng}],15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
  function row(k,v){return '<tr><td>'+k+'</td><td>'+v+'</td></tr>'}
  var layer=L.geoJSON(DATA,{
    pointToLayer:function(f,ll){return L.circleMarker(ll,{radius:7,color:'#000',fillColor:'#ff0',fillOpacity:1})},
    style:function(f){
      if(f.properties.role==='greenspace')return{color:'#2e7d32',weight:1,fillColor:'#a5d6a7',fillOpacity:0.35};
      return{color:COLOURS[f.properties.type]||'#888',weight:4,opacity:0.85};
    },
    onEachFeature:function(f,l){
      var p=f.properties;
      if(p.role==='greenspace'){if(p.name)l.bindPopup('<b>'+p.name+'</b><br>'+p.kind+' · access '+p.access);return}
      if(p.role==='anchor'){l.bindPopup('<b>Search anchor</b><br>'+p.label);return}
      l.bindPopup('<b>#'+p.rank+' · '+p.type+' · '+p.distanceMeters+' m</b><table>'+
        row('execution',p.executionStrategy+' ×'+p.unitRepeats+'  ('+p.repetitionQuality+', dev '+p.deviationMeters+' m, partial '+p.partialMeters+' m)')+
        row('uninterrupted',p.longestUninterruptedMeters+' m ('+Math.round(p.longestUninterruptedFraction*100)+'% of rep) · '+p.interruptionCount+' breaks')+
        row('recovery',p.recoveryHeadroomMeters+' m headroom · '+p.recoverySupport+' (deferred)')+
        row('grade',p.gradeAvgPercent+'% ± '+p.gradeUncertaintyPercent+' ('+p.gradeBand+'), net '+p.netGradePercent+'%, gain '+p.elevationGainMeters+' m ('+p.elevationQuality+')')+
        row('turns',p.turns+' ('+p.sharpTurns+' sharp, mean '+p.meanTurnSeverityDeg+'°)')+
        row('junctions',p.junctions+' · road-cross '+p.roadCrossings+' +'+p.sideJunctions+' side')+
        row('tightest gap',p.tightestFeatureSpacingMeters+' m')+
        row('complexity',p.complexityScore+' (irreg '+p.irregularity+')')+
        row('green space',(p.greenSpaceKind||'—')+' '+(p.greenSpaceCoverage?Math.round(p.greenSpaceCoverage*100)+'% '+p.greenSpaceDesirability:''))+
        row('from anchor',p.distanceFromAnchorMeters+' m · data '+p.dataConfidence)+
      '</table>');
    }
  }).addTo(map);
  map.fitBounds(layer.getBounds().pad(0.1));
  var lg=L.control({position:'bottomright'});
  lg.onAdd=function(){var d=L.DomUtil.create('div','legend');
    d.innerHTML='<b>type</b><br>'+Object.keys(COLOURS).map(function(k){return '<span style="display:inline-block;width:12px;height:12px;background:'+COLOURS[k]+';margin-right:6px"></span>'+k}).join('<br>');
    return d};
  lg.addTo(map);
</script></body></html>
`;
}

// --- main --------------------------------------------------------------

function main(): void {
  const targetMeters = Number(arg("target") ?? 800);
  const onlyType = arg("type");

  const network = loadDevNetwork();
  const grid = loadDevElevationGrid();
  const graph = buildGraph(network);
  const spatial = buildRequirements(targetMeters, parseRecoveryArg(arg("recovery")));
  const requirement = spatial.primarySegment!;
  const anchor: LatLng = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };

  const { candidates, diagnostics } = findCandidatesDetailed({
    graph,
    requirement,
    anchor,
    limit: 50,
  });

  const rows = candidates
    .filter((c) => !onlyType || c.type === onlyType)
    .map((c) => enrich(c, grid));

  mkdirSync(OUT_DIR, { recursive: true });
  const recoveryNeed = spatial.recovery?.needsContinuousSpaceMeters ?? 0;
  const geojson = toGeoJSON(rows, anchor, graph.greenSpaces, recoveryNeed);
  writeFileSync(join(OUT_DIR, "candidates.geojson"), JSON.stringify(geojson, null, 2) + "\n");
  writeFileSync(join(OUT_DIR, "candidates.csv"), toCsv(rows, recoveryNeed));
  writeFileSync(join(OUT_DIR, "viewer.html"), viewerHtml(geojson, anchor));

  // --- console diagnostic ---------------------------------------------
  const lens = rows.map((r) => r.c.distanceMeters);
  const rec = spatial.recovery;
  const sessionUnit = sessionUnitMeters(spatial);
  console.log(`\n=== Candidate diagnostics — ${DEV_LOCATION.label} ===`);
  console.log(`anchor ${anchor.lat}, ${anchor.lng}   interval target ${targetMeters} m   reps ${requirement.repetitions}`);
  console.log(
    `recovery: ${
      rec
        ? `${rec.source} · needs ~${rec.needsContinuousSpaceMeters} m continuous space${rec.distanceIsEstimate ? " (estimate)" : ""}`
        : "none"
    }   cohesive-venue: ${spatial.cohesiveVenue}` +
      (sessionUnit ? `   session unit (rep+recovery): ~${sessionUnit} m` : ""),
  );
  console.log(`graph: ${graph.nodes.size} nodes / ${graph.edges.size} directed edges / ${graph.greenSpaces.length} green spaces`);
  console.log(`elevation grid: ${grid.rows}×${grid.cols} @ ~${grid.spacingMeters} m (${grid.source})`);
  console.log(`raw: straight ${diagnostics.raw.straight}, out_and_back ${diagnostics.raw.out_and_back}, loop ${diagnostics.raw.loop}`);
  console.log(
    `returned ${rows.length}` +
      (lens.length ? `   distance range ${Math.round(Math.min(...lens))}–${Math.round(Math.max(...lens))} m` : ""),
  );
  console.log("");

  rows.forEach((r, i) => {
    const c = r.c;
    const s = c.execution.best;
    const it = c.interruption;
    console.log(
      `#${String(i + 1).padStart(2)}  ${c.type.toUpperCase().padEnd(12)} ${String(Math.round(c.distanceMeters)).padStart(4)} m   ${c.execution.unitsPerRep}×unit`,
    );
    console.log(
      `      execution: ${s.summary}  [${s.quality}, deviation ${s.deviationMeters} m, partial ${s.partialMeters} m]`,
    );
    console.log(
      `      uninterrupted: ${it.longestUninterruptedMeters} m longest (${Math.round(it.longestUninterruptedFraction * 100)}% of rep) · ${it.interruptionCount} breaks · mean ${it.meanUninterruptedMeters} m`,
    );
    console.log(
      `      recovery: headroom ${c.recoveryHeadroomMeters} m · support ${recoverySupport(c, rec?.needsContinuousSpaceMeters ?? 0)} [deferred signal]`,
    );
    console.log(
      `      elevation: ${r.gradeBand} (avg |grade| ${r.grade}% ± ${r.gradeUncertainty}, net ${r.netGradePercent >= 0 ? "+" : ""}${r.netGradePercent}%, gain ${r.gainMeters} m, ${r.elevQuality})`,
    );
    console.log(
      `      complexity ${c.complexity.score}  ·  turns ${c.complexity.turns} (${c.complexity.sharpTurns} sharp, mean ${c.complexity.meanTurnSeverityDeg}°) · junctions ${c.complexity.junctions} · road-cross ${c.roadCrossingCount} (+${c.sideJunctionCount} side) · tightest gap ${c.complexity.tightestFeatureSpacingMeters} m · irreg ${c.complexity.irregularity}`,
    );
    console.log(
      `      green: ${greenLabel(c)}  ·  ${c.distanceFromAnchorMeters} m from anchor · data ${dataConfidence(r)}${c.trafficFree ? " · traffic-free" : ""}${c.osm.wayNames.length ? " · " + c.osm.wayNames.join(" / ") : ""}`,
    );
    console.log("");
  });

  console.log("proposed scoring dimensions (weights NOT set):");
  for (const d of SCORING_DIMENSIONS) console.log(`  - ${d.key.padEnd(18)} ${d.title}`);
  console.log("");
  console.log(`GeoJSON → ${join(OUT_DIR, "candidates.geojson")}`);
  console.log(`CSV     → ${join(OUT_DIR, "candidates.csv")}`);
  console.log(`Viewer  → ${join(OUT_DIR, "viewer.html")}`);
}

main();
