/**
 * Dev tool: build a complete `SessionPlan` (warm-up → venue → reps/recovery →
 * cool-down) against the real-neighbourhood fixture, print it, and emit a
 * self-contained map viewer.
 *
 *   npm run dev:session
 *   npm run dev:session -- --target 400 --reps 10 --recovery 200m
 *   npm run dev:session -- --warmup 1000 --cooldown 3000 --profile tempo
 *
 * Outputs (git-ignored, in .dev-output/):
 *   session.geojson        FeatureCollection — one Feature per labelled section
 *   session-viewer.html    self-contained Leaflet map, colour-coded by section
 *
 * Dev-only. Never imported by the app. Anchor = the developer test location.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { LatLng, SessionPlan, SessionSection, StepTarget } from "@/core";
import { parseWorkout } from "@/workout/parse-structured";
import { buildGraph } from "@/analysis/graph/build-graph";
import { planSessionFromGraph } from "@/services/session-planner";
import {
  DEV_LOCATION,
  requireDevFixture,
  loadDevElevationGrid,
  loadDevNetwork,
} from "../test/fixtures/real/load";

requireDevFixture();

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".dev-output");
const ANCHOR: LatLng = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

/** `60s` / `200m` → StepTarget. Default 60 s. */
function parseTargetArg(raw: string | undefined, fallback = "60s"): StepTarget {
  const s = raw ?? fallback;
  const m = s.match(/^(\d+)\s*(s|m)$/);
  if (!m) throw new Error(`expected "60s" or "200m", got "${s}"`);
  const n = Number(m[1]);
  return m[2] === "s" ? { mode: "time", durationSeconds: n } : { mode: "distance", distanceMeters: n };
}

function fmtM(m: number): string {
  return `${Math.round(m).toLocaleString("en-GB")} m`;
}
function fmtMin(seconds: number): string {
  return `~${Math.round(seconds / 60)} min`;
}

// --- build the workout ------------------------------------------------

const target = Number(arg("target") ?? 800);
const reps = Number(arg("reps") ?? 5);
const recovery = parseTargetArg(arg("recovery"));
const warmupM = Number(arg("warmup") ?? 2000);
const cooldownM = Number(arg("cooldown") ?? 2000);
const profile = arg("profile") ?? "intervals";

const steps: unknown[] = [];
if (warmupM > 0) steps.push({ kind: "warmup", target: { mode: "distance", distanceMeters: warmupM }, repeat: 1 });
steps.push({
  kind: profile === "tempo" ? "tempo" : "interval",
  target: { mode: "distance", distanceMeters: target },
  repeat: reps,
  recovery: { target: recovery },
});
if (cooldownM > 0) steps.push({ kind: "cooldown", target: { mode: "distance", distanceMeters: cooldownM }, repeat: 1 });

const parsed = parseWorkout({ source: "structured", steps });
if (!parsed.ok) throw new Error(parsed.error.message);
const workout = parsed.value;

// --- plan ------------------------------------------------------------

async function main(): Promise<void> {
const graph = buildGraph(loadDevNetwork());
const grid = loadDevElevationGrid();

const result = await planSessionFromGraph({
  graph,
  elevationGrid: grid,
  start: ANCHOR,
  workout,
  profile,
});
if (!result.ok) {
  console.error(`session planning failed: ${result.error.kind} — ${result.error.message}`);
  process.exit(1);
}
const plan = result.value;

// --- console diagnostic --------------------------------------------

const recLabel =
  recovery.mode === "time" ? `${recovery.durationSeconds}s` : `${recovery.distanceMeters}m`;

console.log(`\n${"═".repeat(70)}`);
console.log("SESSION PLAN\n");
console.log("Workout:");
console.log(`  ${reps} × ${target}m   (${profile})`);
console.log(`  recovery: ${recLabel}\n`);
console.log("Start:");
console.log(`  ${ANCHOR.lat.toFixed(4)}, ${ANCHOR.lng.toFixed(4)}   [${DEV_LOCATION.label}]\n`);

if (plan.warmup) {
  console.log("Warm-up:");
  console.log(`  ${fmtM(plan.warmup.routedMeters)}  ·  ${fmtMin(plan.warmup.estimatedDurationSeconds)}   (asked ${fmtM(plan.warmup.requestedMeters)})\n`);
}

if (plan.venue) {
  const v = plan.venue;
  console.log("Venue:");
  console.log(`  ${v.type} · ${fmtM(v.unitMeters)}${v.greenSpaceName ? ` · ${v.greenSpaceName}` : ""}`);
  console.log(`  execution: ${v.execution.summary}  [${v.execution.quality}]\n`);
}

const work = plan.sections.filter((s) => s.kind === "work");
const recov = plan.sections.filter((s) => s.kind === "recovery");
console.log("Workout:");
console.log(`  ${work.length} × ${fmtM(work[0]?.distanceMeters ?? 0)}${work[0]?.distanceIsEstimate ? " (est)" : ""}  (${work[0]?.effort ?? "hard"})`);
if (recov.length) {
  console.log(`  ${recov.length} × recovery ${fmtM(recov[0]!.distanceMeters)}${recov[0]!.distanceIsEstimate ? " (est)" : ""} ${recov[0]!.effort}`);
}
console.log("");

if (plan.cooldown) {
  console.log("Cool-down:");
  console.log(`  ${fmtM(plan.cooldown.routedMeters)}  ·  ${fmtMin(plan.cooldown.estimatedDurationSeconds)}   (asked ${fmtM(plan.cooldown.requestedMeters)})\n`);
}

console.log("TOTAL:");
console.log(
  `  ${(plan.totals.distanceMeters / 1000).toFixed(1)} km${plan.totals.distanceHasEstimates ? " (has estimates)" : ""}` +
    `  ·  ${fmtMin(plan.totals.estimatedDurationSeconds)}`,
);
console.log(`${"═".repeat(70)}\n`);

console.log(`${plan.sections.length} sections:`);
for (const s of plan.sections) {
  console.log(
    `  #${String(s.sequence).padStart(2)}  ${s.kind.padEnd(9)} ${s.label.padEnd(14)} ` +
      `${fmtM(s.distanceMeters).padStart(9)}  ${fmtMin(s.estimatedDurationSeconds).padStart(7)}` +
      `${s.retracesPreviousGeometry ? "  ↩ retrace" : ""}`,
  );
}

// --- outputs -------------------------------------------------------

const SECTION_COLOUR: Record<SessionSection["kind"], string> = {
  warmup: "#2563eb",
  work: "#dc2626",
  recovery: "#f59e0b",
  cooldown: "#059669",
};

function toGeoJSON(p: SessionPlan) {
  const point = (at: LatLng, role: string, label: string) => ({
    type: "Feature" as const,
    properties: { role, label },
    geometry: { type: "Point" as const, coordinates: [at.lng, at.lat] },
  });
  return {
    type: "FeatureCollection" as const,
    properties: {
      attribution: p.attribution,
      totalKm: Math.round(p.totals.distanceMeters / 100) / 10,
      totalMin: Math.round(p.totals.estimatedDurationSeconds / 60),
    },
    features: [
      point(p.start, "start", "Start"),
      point(p.end, "end", p.endIsStart ? "Finish (= start)" : "Finish"),
      ...p.sections.map((s) => ({
        type: "Feature" as const,
        properties: {
          role: "section",
          kind: s.kind,
          label: s.label,
          sequence: s.sequence,
          distanceMeters: Math.round(s.distanceMeters),
          estimatedDurationSeconds: s.estimatedDurationSeconds,
          retraces: s.retracesPreviousGeometry,
          colour: SECTION_COLOUR[s.kind],
        },
        geometry: {
          type: "LineString" as const,
          coordinates: s.geometry.map((pt) => [pt.lng, pt.lat]),
        },
      })),
    ],
  };
}

function viewerHtml(geojson: unknown, anchor: LatLng): string {
  return `<!doctype html>
<html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Session plan — ${DEV_LOCATION.label}</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html,body,#map{height:100%;margin:0}
  .panel{background:#fff;padding:10px 12px;font:13px/1.5 system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.3);border-radius:4px;max-width:260px}
  .panel h3{margin:0 0 6px;font-size:13px}
  .sw{display:inline-block;width:12px;height:12px;margin-right:6px;border-radius:2px;vertical-align:-1px}
  .leaflet-popup-content{font:12px/1.5 system-ui,sans-serif}
</style></head><body><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var DATA=${JSON.stringify(geojson)};
  var map=L.map('map').setView([${anchor.lat},${anchor.lng}],15);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
  var layer=L.geoJSON(DATA,{
    pointToLayer:function(f,ll){return L.circleMarker(ll,{radius:7,color:'#000',weight:2,fillColor:f.properties.role==='start'?'#111':'#fff',fillOpacity:1})},
    style:function(f){return{color:f.properties.colour||'#888',weight:5,opacity:0.85,dashArray:f.properties.retraces?'2 6':null}},
    onEachFeature:function(f,l){
      var p=f.properties;
      if(p.role==='start'||p.role==='end'){l.bindPopup('<b>'+p.label+'</b>');return}
      l.bindPopup('<b>'+p.label+'</b><br>'+p.kind+' · '+p.distanceMeters+' m · ~'+Math.round(p.estimatedDurationSeconds/60)+' min'+(p.retraces?'<br><i>retraces earlier ground</i>':''));
    }
  }).addTo(map);
  map.fitBounds(layer.getBounds().pad(0.1));
  var info=L.control({position:'topright'});
  info.onAdd=function(){var d=L.DomUtil.create('div','panel');
    d.innerHTML='<h3>Session · '+DATA.properties.totalKm+' km · ~'+DATA.properties.totalMin+' min</h3>'+
      [['warmup','#2563eb','Warm-up'],['work','#dc2626','Work'],['recovery','#f59e0b','Recovery'],['cooldown','#059669','Cool-down']]
        .map(function(r){return '<span class="sw" style="background:'+r[1]+'"></span>'+r[2]}).join('<br>')+
      '<br><small style="color:#666">dashed = retraces earlier ground</small>';
    return d};
  info.addTo(map);
</script></body></html>
`;
}

mkdirSync(OUT_DIR, { recursive: true });
const geojson = toGeoJSON(plan);
writeFileSync(join(OUT_DIR, "session.geojson"), JSON.stringify(geojson, null, 2) + "\n");
writeFileSync(join(OUT_DIR, "session-viewer.html"), viewerHtml(geojson, ANCHOR));
console.log(`\nGeoJSON → ${join(OUT_DIR, "session.geojson")}`);
console.log(`Viewer  → ${join(OUT_DIR, "session-viewer.html")}`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
