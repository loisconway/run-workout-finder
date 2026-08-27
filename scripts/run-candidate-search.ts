/**
 * Dev tool: run candidate search against the real-neighbourhood fixture and
 * emit results for visual inspection.
 *
 *   npm run dev:candidates                 # 800 m interval search, all types
 *   npm run dev:candidates -- --target 400 --type out_and_back
 *
 * Outputs (git-ignored, in .dev-output/):
 *   candidates.geojson   FeatureCollection — open in geojson.io, QGIS, GitHub…
 *   viewer.html          self-contained Leaflet map of the same data
 *
 * Dev-only. Never imported by the app. The search anchor is the developer test
 * location from test/fixtures/real/dev-location.ts.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { GreenSpace, LatLng, RouteCandidate, SegmentRequirement } from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";
import {
  findCandidatesDetailed,
  seedsNearAnchor,
} from "@/analysis/candidates";
import { translateWorkout } from "@/recommend/requirements";
import { parseWorkout } from "@/workout/parse-structured";
import { loadDevNetwork, DEV_LOCATION } from "../test/fixtures/real/load";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "..", ".dev-output");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

function buildRequirement(targetMeters: number): SegmentRequirement {
  // Go through the real pipeline: structured Workout → SpatialRequirements.
  const parsed = parseWorkout({
    source: "structured",
    steps: [
      { kind: "warmup", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
      { kind: "interval", target: { mode: "distance", distanceMeters: targetMeters }, repeat: 5 },
      { kind: "recovery", target: { mode: "distance", distanceMeters: 200 }, repeat: 5 },
      { kind: "cooldown", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.error.message);
  const anchor: LatLng = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };
  const spatial = translateWorkout(parsed.value, { anchor });
  if (!spatial.primarySegment) throw new Error("no primary segment produced");
  return spatial.primarySegment;
}

function suitabilityNotes(c: RouteCandidate): string[] {
  const notes: string[] = [];
  if (c.greenSpace) {
    const pct = Math.round(c.greenSpace.coverage * 100);
    const where = c.greenSpace.name ?? `a ${c.greenSpace.kind.replace("_", " ")}`;
    notes.push(
      pct >= 95
        ? `stays inside ${where}`
        : `${pct}% inside ${where}`,
    );
  }
  if (c.trafficFree) notes.push("traffic-free — never meets a road");
  if (c.roadCrossingCount > 0) {
    notes.push(`crosses a road ${c.roadCrossingCount}× per rep — interruption risk`);
  }
  if (c.sideJunctionCount > 0) {
    notes.push(`${c.sideJunctionCount} side turning(s) (one side only — probably runnable through)`);
  }
  if (c.type === "straight" && c.turnCount === 0) notes.push("no turns — clean rep line");
  if (c.type === "straight" && c.turnCount > 1) notes.push(`${c.turnCount} turns — not truly straight`);
  if (c.type === "out_and_back") notes.push("one 180° turnaround");
  if (c.type === "loop" && c.turnCount >= 5) notes.push(`${c.turnCount} turns — wiggly loop`);
  if (c.crossingCount > 0) notes.push(`${c.crossingCount} mapped pedestrian crossing(s)`);
  if (c.osm.traffic.includes("high")) notes.push("borders busy road");
  if (c.osm.runnability.includes("poor")) notes.push("some low-quality sections");
  if (c.osm.surfaces.length === 1 && c.osm.surfaces[0] === "unknown") {
    notes.push("surface unknown (not tagged) — assume pavement/park path");
  } else if (c.osm.surfaces.some((s) => s === "loose")) {
    notes.push("includes loose surface");
  }
  if (c.distanceFromAnchorMeters > 1200) notes.push(`${c.distanceFromAnchorMeters} m from anchor`);
  return notes;
}

function greenSpaceFeatures(spaces: GreenSpace[], anchor: LatLng) {
  // Only the ones near the anchor — keeps the viewer file small.
  return spaces
    .filter(
      (g) =>
        g.bbox.south - 0.02 <= anchor.lat &&
        g.bbox.north + 0.02 >= anchor.lat &&
        g.bbox.west - 0.03 <= anchor.lng &&
        g.bbox.east + 0.03 >= anchor.lng,
    )
    .map((g) => ({
      type: "Feature" as const,
      properties: { role: "greenspace", name: g.name ?? "", kind: g.kind },
      geometry: {
        type: "Polygon" as const,
        coordinates: g.rings.map((ring) => [
          ...ring.map((p) => [p.lng, p.lat]),
          [ring[0]!.lng, ring[0]!.lat],
        ]),
      },
    }));
}

function toGeoJSON(candidates: RouteCandidate[], anchor: LatLng, greens: GreenSpace[]) {
  return {
    type: "FeatureCollection" as const,
    features: [
      ...greenSpaceFeatures(greens, anchor),
      {
        type: "Feature" as const,
        properties: { role: "anchor", label: DEV_LOCATION.label },
        geometry: { type: "Point" as const, coordinates: [anchor.lng, anchor.lat] },
      },
      ...candidates.map((c, i) => ({
        type: "Feature" as const,
        properties: {
          rank: i + 1,
          id: c.id,
          routeType: c.type,
          distanceMeters: Math.round(c.distanceMeters),
          turnCount: c.turnCount,
          junctionCount: c.junctionCount,
          roadCrossingCount: c.roadCrossingCount,
          sideJunctionCount: c.sideJunctionCount,
          trafficFree: c.trafficFree,
          crossingCount: c.crossingCount,
          repeatsSupported: c.repeatsSupported,
          distanceFromAnchorMeters: c.distanceFromAnchorMeters,
          surfaces: c.osm.surfaces.join(", "),
          traffic: c.osm.traffic.join(", "),
          wayNames: c.osm.wayNames.join(" · "),
          greenSpace: c.greenSpace
            ? `${c.greenSpace.name ?? c.greenSpace.kind} (${Math.round(c.greenSpace.coverage * 100)}%)`
            : "",
          notes: suitabilityNotes(c).join("; "),
        },
        geometry: {
          type: "LineString" as const,
          coordinates: c.path.map((p) => [p.lng, p.lat]),
        },
      })),
    ],
  };
}

const TYPE_COLOURS: Record<string, string> = {
  straight: "#e6194B",
  out_and_back: "#3cb44b",
  loop: "#4363d8",
};

function viewerHtml(geojson: unknown, anchor: LatLng): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Candidate search — ${DEV_LOCATION.label}</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { height: 100%; margin: 0; }
  .legend { background: #fff; padding: 8px 10px; font: 13px/1.4 system-ui, sans-serif; box-shadow: 0 1px 4px rgba(0,0,0,.3); border-radius: 4px; }
  .legend b { display:block; margin-bottom:4px; }
  .sw { display:inline-block; width:12px; height:12px; margin-right:6px; vertical-align:middle; }
  .leaflet-popup-content { font: 13px/1.45 system-ui, sans-serif; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var DATA = ${JSON.stringify(geojson)};
  var COLOURS = ${JSON.stringify(TYPE_COLOURS)};
  var map = L.map('map').setView([${anchor.lat}, ${anchor.lng}], 15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  var layer = L.geoJSON(DATA, {
    pointToLayer: function (f, latlng) {
      return L.circleMarker(latlng, { radius: 7, color: '#000', fillColor: '#ff0', fillOpacity: 1 });
    },
    style: function (f) {
      if (f.properties.role === 'greenspace') {
        return { color: '#2e7d32', weight: 1, fillColor: '#a5d6a7', fillOpacity: 0.35 };
      }
      return { color: COLOURS[f.properties.routeType] || '#888', weight: 4, opacity: 0.85 };
    },
    onEachFeature: function (f, l) {
      var p = f.properties;
      if (p.role === 'greenspace') { if (p.name) l.bindPopup('<b>' + p.name + '</b><br>' + p.kind); return; }
      if (p.role === 'anchor') { l.bindPopup('<b>Search anchor</b><br>' + p.label); return; }
      l.bindPopup(
        '<b>#' + p.rank + ' · ' + p.routeType + (p.trafficFree ? ' · traffic-free' : '') + '</b><br>' +
        p.distanceMeters + ' m · ' + p.roadCrossingCount + ' road-crossings · ' + p.sideJunctionCount + ' side-turnings · ' + p.turnCount + ' turns<br>' +
        (p.wayNames ? '<i>' + p.wayNames + '</i><br>' : '') +
        'surface: ' + (p.surfaces || 'n/a') + '<br>' +
        (p.notes ? '<br>' + p.notes : '')
      );
    }
  }).addTo(map);
  map.fitBounds(layer.getBounds().pad(0.1));

  var legend = L.control({ position: 'bottomright' });
  legend.onAdd = function () {
    var d = L.DomUtil.create('div', 'legend');
    d.innerHTML = '<b>Candidate type</b>' +
      Object.keys(COLOURS).map(function (k) {
        return '<span class="sw" style="background:' + COLOURS[k] + '"></span>' + k;
      }).join('<br>');
    return d;
  };
  legend.addTo(map);
</script>
</body>
</html>
`;
}

function main(): void {
  const targetMeters = Number(arg("target") ?? 800);
  const onlyType = arg("type");

  const network = loadDevNetwork();
  const graph = buildGraph(network);
  const requirement = buildRequirement(targetMeters);
  const anchor: LatLng = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };

  const seeds = seedsNearAnchor(graph, anchor, requirement.targetLengthMeters * 1.5 + 300);

  const { candidates, diagnostics } = findCandidatesDetailed({
    graph,
    requirement,
    anchor,
    seedNodeIds: seeds,
    limit: 40,
  });

  const shown = onlyType
    ? candidates.filter((c) => c.type === onlyType)
    : candidates;

  mkdirSync(OUT_DIR, { recursive: true });
  const geojson = toGeoJSON(shown, anchor, graph.greenSpaces);
  writeFileSync(join(OUT_DIR, "candidates.geojson"), JSON.stringify(geojson, null, 2) + "\n");
  writeFileSync(join(OUT_DIR, "viewer.html"), viewerHtml(geojson, anchor));

  // --- human-readable summary --------------------------------------------
  const lens = shown.map((c) => c.distanceMeters);
  console.log(`\n=== Candidate search — ${DEV_LOCATION.label} ===`);
  console.log(`anchor ${anchor.lat}, ${anchor.lng}   target ${targetMeters} m ± ${requirement.toleranceMeters} m   reps ${requirement.repetitions}`);
  console.log(`graph: ${graph.nodes.size} nodes / ${graph.edges.size} directed edges / ${graph.greenSpaces.length} green spaces   seeds: ${diagnostics.seedCount}`);
  console.log(`raw candidates: straight ${diagnostics.raw.straight}, out_and_back ${diagnostics.raw.out_and_back}, loop ${diagnostics.raw.loop}`);
  console.log(`in-park candidates returned: ${shown.filter((c) => c.greenSpace).length}`);
  console.log(`returned: ${shown.length}` + (lens.length ? `   distance range ${Math.round(Math.min(...lens))}–${Math.round(Math.max(...lens))} m` : ""));
  console.log("");

  shown.forEach((c, i) => {
    console.log(`#${i + 1}  ${c.type.toUpperCase().padEnd(13)} ${Math.round(c.distanceMeters)} m${c.trafficFree ? "  [traffic-free]" : ""}`);
    console.log(`    road-crossings ${c.roadCrossingCount} · side-turnings ${c.sideJunctionCount} · turns ${c.turnCount} · junctions ${c.junctionCount} · ${c.distanceFromAnchorMeters} m from anchor`);
    if (c.osm.wayNames.length) console.log(`    ways: ${c.osm.wayNames.join(" · ")}`);
    console.log(`    surface: ${c.osm.surfaces.join(", ")} · traffic: ${c.osm.traffic.join(", ")}`);
    const notes = suitabilityNotes(c);
    if (notes.length) console.log(`    notes: ${notes.join("; ")}`);
    console.log("");
  });

  console.log(`GeoJSON  → ${join(OUT_DIR, "candidates.geojson")}`);
  console.log(`Viewer   → ${join(OUT_DIR, "viewer.html")}  (open in a browser)`);
}

main();
