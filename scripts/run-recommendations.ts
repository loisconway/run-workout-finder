/**
 * Dev tool: run the recommendation scorer on the NW London fixture for a set
 * of real scenarios, and print the ranked shortlist WITH the per-dimension
 * score breakdown for every candidate.
 *
 *   npm run dev:recommend                 # all scenarios
 *   npm run dev:recommend -- --scenario A # just one
 *   npm run dev:recommend -- --experiment # the strategy-comparison table
 *
 * Dev-only. No UI, no AI. The scorer/profiles are pure; this just wires the
 * fixture through them.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";
import type { LatLng, RouteCandidate, SpatialRequirements, Workout } from "@/core";
import { sessionUnitMeters } from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";
import { findCandidates } from "@/analysis/candidates";
import { profileFromGrid } from "@/analysis/elevation/grid";
import { parseWorkout } from "@/workout/parse-structured";
import { translateWorkout } from "@/recommend/requirements";
import { recommend } from "@/recommend/recommend";
import {
  loadDevNetwork,
  loadDevElevationGrid,
  DEV_LOCATION,
  requireDevFixture,
} from "../test/fixtures/real/load";

requireDevFixture();

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", ".dev-output");
const ANCHOR: LatLng = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

interface Scenario {
  id: string;
  label: string;
  profile: string;
  workout: Workout;
}

const SCENARIOS: Scenario[] = [
  {
    id: "A",
    label: "5 × 800 m, 1 min recovery, flat preferred",
    profile: "intervals",
    workout: wk([
      { kind: "interval", target: dist(800), repeat: 5, recovery: { target: time(60) } },
    ]),
  },
  {
    id: "B",
    label: "5 × 800 m, 200 m recovery, flat preferred",
    profile: "intervals",
    workout: wk([
      { kind: "interval", target: dist(800), repeat: 5, recovery: { target: dist(200) } },
    ]),
  },
  {
    id: "C",
    label: "10 × 400 m, 1 min recovery",
    profile: "intervals",
    workout: wk([
      { kind: "interval", target: dist(400), repeat: 10, recovery: { target: time(60) } },
    ]),
  },
  {
    id: "D",
    label: "6 × 1 km, 90 sec recovery",
    profile: "intervals",
    workout: wk([
      { kind: "interval", target: dist(1000), repeat: 6, recovery: { target: time(90) } },
    ]),
  },
  {
    id: "E",
    label: "20 min tempo",
    profile: "tempo",
    workout: wk([{ kind: "tempo", target: time(1200), repeat: 1 }]),
  },
];

function dist(distanceMeters: number) {
  return { mode: "distance" as const, distanceMeters };
}
function time(durationSeconds: number) {
  return { mode: "time" as const, durationSeconds };
}
function wk(steps: unknown[]): Workout {
  const parsed = parseWorkout({ source: "structured", steps });
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

// --- pipeline ---------------------------------------------------------

const network = loadDevNetwork();
const grid = loadDevElevationGrid();
const graph = buildGraph(network);

function candidatesFor(spatial: SpatialRequirements): RouteCandidate[] {
  const raw = findCandidates({
    graph,
    requirement: spatial.primarySegment!,
    anchor: ANCHOR,
    limit: 60,
  });
  // Attach elevation (the scorer expects it; a missing profile → neutral flatness).
  return raw.map((c) => ({ ...c, elevation: profileFromGrid(c.path, grid) }));
}

function runScenario(s: Scenario): void {
  const spatial = translateWorkout(s.workout, { anchor: ANCHOR });
  const req = spatial.primarySegment!;
  const candidates = candidatesFor(spatial);
  const ranked = recommend(candidates, spatial, { profile: s.profile, limit: 10 });

  const rec = spatial.recovery;
  console.log(`\n${"═".repeat(78)}`);
  console.log(`Scenario ${s.id} — ${s.label}   [profile: ${s.profile}]`);
  console.log(
    `rep ${req.targetLengthMeters} m${req.lengthIsEstimate ? " (est)" : ""} × ${req.repetitions}` +
      (rec
        ? `   recovery ~${rec.needsContinuousSpaceMeters} m${rec.distanceIsEstimate ? " (est)" : ""}` +
          `   session unit ~${sessionUnitMeters(spatial)} m`
        : "   no recovery") +
      `   candidates: ${candidates.length}`,
  );
  console.log("─".repeat(78));

  ranked.forEach((r, i) => {
    const c = r.candidate;
    console.log(
      `#${String(i + 1).padStart(2)}  total ${String(r.score.total).padStart(5)}  ` +
        `${c.type.padEnd(12)} ${String(Math.round(c.distanceMeters)).padStart(4)} m  ` +
        `${c.execution.best.kind}/${c.execution.best.quality}  ` +
        `${c.distanceFromAnchorMeters} m away  ${c.osm.wayNames.join(" / ") || (c.greenSpace?.name ?? "")}`,
    );
    console.log(`      ${breakdownLine(r.score.dimensions)}`);
    console.log(
      `      quality ${r.score.quality}  ·  confidence ${r.score.confidence} (${r.score.confidenceDetail})`,
    );
    if (r.reasons.length) {
      console.log(
        `      why: ${r.reasons.map((x) => (x.kind === "positive" ? "＋ " : "⚠ ") + x.text).join("  ·  ")}`,
      );
    }
    if (r.warnings.length) console.log(`      ! ${r.warnings.join("  ·  ")}`);
    console.log("");
  });
}

function breakdownLine(dims: RouteRecommendationDim[]): string {
  return dims
    .map((d) => `${d.key}:${fmtPts(d.weightedPoints)}(${d.subScore.toFixed(2)})`)
    .join("  ");
}
type RouteRecommendationDim = { key: string; subScore: number; weight: number; weightedPoints: number };
function fmtPts(p: number): string {
  return (p >= 0 ? "+" : "") + p.toFixed(3);
}

// --- strategy-comparison experiment ---------------------------------

function runExperiment(): void {
  const spatial = translateWorkout(SCENARIOS[0]!.workout, { anchor: ANCHOR });
  const candidates = candidatesFor(spatial);
  const ranked = recommend(candidates, spatial, { profile: "intervals" });

  const pick = (
    label: string,
    fn: (c: RouteCandidate) => boolean,
  ): { label: string; rec: (typeof ranked)[number] } | undefined => {
    const rec = ranked.find((r) => fn(r.candidate));
    return rec ? { label, rec } : undefined;
  };

  const picks = [
    pick("exact ~800 m straight", (c) => c.type === "straight" && Math.abs(c.distanceMeters - 800) < 90 && c.execution.best.kind === "direct"),
    pick("~400 m loop (× 2)", (c) => c.type === "loop" && c.distanceMeters < 500),
    pick("~600–720 m loop", (c) => c.type === "loop" && c.distanceMeters >= 640 && c.distanceMeters <= 760),
    pick("complicated ~800 m park loop", (c) => c.type === "loop" && Math.abs(c.distanceMeters - 800) < 120 && c.complexity.score >= 0.3 && !!c.greenSpace),
    pick("quiet residential route", (c) => !c.greenSpace && !c.trafficFree && c.osm.traffic.some((t) => t === "low") && c.roadCrossingCount === 0),
    pick("canal / path route", (c) => c.osm.wayNames.some((n) => /canal|towpath/i.test(n))),
    pick("cemetery route", (c) => c.greenSpace?.kind === "cemetery"),
  ].filter((x): x is NonNullable<typeof x> => x !== undefined);

  console.log(`\n${"═".repeat(78)}`);
  console.log("STRATEGY COMPARISON — 5 × 800 m, 1 min recovery, intervals profile");
  console.log("─".repeat(78));
  for (const { label, rec } of picks) {
    const c = rec.candidate;
    const rank = ranked.indexOf(rec) + 1;
    console.log(
      `\n■ ${label}   →   rank #${rank} / ${ranked.length}   total ${rec.score.total}`,
    );
    console.log(
      `  ${c.type} ${Math.round(c.distanceMeters)} m · ${c.execution.best.summary} · ` +
        `${c.distanceFromAnchorMeters} m away · ${c.osm.wayNames.join(" / ") || c.greenSpace?.name || "unnamed"}`,
    );
    for (const d of rec.score.dimensions) {
      console.log(
        `    ${d.key.padEnd(14)} ${fmtPts(d.weightedPoints)}  (sub ${d.subScore.toFixed(2)} × w ${d.weight})  ${d.detail}`,
      );
    }
    console.log(`    ${"confidence".padEnd(14)} ${rec.score.confidence}  (${rec.score.confidenceDetail})`);
    console.log(`    ${"TOTAL".padEnd(14)} ${rec.score.total}   (quality ${rec.score.quality})`);
  }
}

// --- main ------------------------------------------------------------

mkdirSync(OUT_DIR, { recursive: true });
const only = arg("scenario");
const experimentOnly = process.argv.includes("--experiment");

if (!experimentOnly) {
  for (const s of SCENARIOS) {
    if (only && s.id !== only) continue;
    runScenario(s);
  }
}
if (!only || experimentOnly) runExperiment();

// machine-readable dump of scenario A for inspection
const aSpatial = translateWorkout(SCENARIOS[0]!.workout, { anchor: ANCHOR });
const aRanked = recommend(candidatesFor(aSpatial), aSpatial, { profile: "intervals" });
writeFileSync(
  join(OUT_DIR, "recommendations-A.json"),
  JSON.stringify(
    aRanked.map((r) => ({
      total: r.score.total,
      quality: r.score.quality,
      confidence: r.score.confidence,
      type: r.candidate.type,
      distanceMeters: Math.round(r.candidate.distanceMeters),
      distanceFromAnchorMeters: r.candidate.distanceFromAnchorMeters,
      ways: r.candidate.osm.wayNames,
      greenSpace: r.candidate.greenSpace?.name ?? null,
      dimensions: r.score.dimensions,
      reasons: r.reasons,
      warnings: r.warnings,
    })),
    null,
    2,
  ) + "\n",
);
console.log(`\n→ ${join(OUT_DIR, "recommendations-A.json")}`);
