import { describe, expect, it } from "vitest";
import { buildGraph } from "@/analysis/graph/build-graph";
import { findCandidates } from "@/analysis/candidates";
import { profileFromGrid } from "@/analysis/elevation/grid";
import { parseWorkout } from "@/workout/parse-structured";
import { translateWorkout } from "@/recommend/requirements";
import { recommend } from "@/recommend/recommend";
import {
  DEV_LOCATION,
  HAS_DEV_FIXTURE,
  loadDevElevationGrid,
  loadDevNetwork,
} from "@test/fixtures/real/load";
import { haversineMeters } from "@/core";
import { planSessionFromGraph, planSessionsFromGraph } from "./session-planner";

const graph = buildGraph(loadDevNetwork());
const grid = loadDevElevationGrid();
const START = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };

const dist = (distanceMeters: number) => ({ mode: "distance" as const, distanceMeters });
const time = (durationSeconds: number) => ({ mode: "time" as const, durationSeconds });

function workout(steps: unknown[]) {
  const parsed = parseWorkout({ source: "structured", steps });
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

const FULL = [
  { kind: "warmup", target: dist(2000), repeat: 1 },
  { kind: "interval", target: dist(800), repeat: 5, recovery: { target: time(60) } },
  { kind: "cooldown", target: dist(2000), repeat: 1 },
];

describe.skipIf(!HAS_DEV_FIXTURE)("planSessionFromGraph — real fixture", () => {
  it("produces a complete, contiguous session for 5 × 800 m with 2 km WU/CD", async () => {
    const res = await planSessionFromGraph({
      graph,
      elevationGrid: grid,
      start: START,
      workout: workout(FULL),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const plan = res.value;

    expect(plan.sections[0]!.kind).toBe("warmup");
    expect(plan.sections.at(-1)!.kind).toBe("cooldown");
    expect(plan.sections.every((s, i) => s.sequence === i)).toBe(true);
    expect(plan.sections.filter((s) => s.kind === "work")).toHaveLength(5);
    expect(plan.sections.filter((s) => s.kind === "recovery")).toHaveLength(4);

    expect(plan.venue).toBeDefined();
    expect(plan.warmup!.requestedMeters).toBe(2000);
    expect(plan.warmup!.routedMeters).toBeGreaterThan(0);
    expect(plan.cooldown!.routedMeters).toBeGreaterThan(0);
    expect(plan.geometry.length).toBeGreaterThan(10);

    // WU + 5 reps + 4 recoveries + CD — sane bounds for this session
    expect(plan.totals.distanceMeters).toBeGreaterThan(4000);
    expect(plan.totals.distanceMeters).toBeLessThan(20000);
    expect(plan.totals.estimatedDurationSeconds).toBeGreaterThan(0);
    expect(plan.attribution).toMatch(/OpenStreetMap/);
  });

  it("chooses the venue by interval-route score, not by warm-up distance", async () => {
    const w = workout(FULL);
    const spatial = translateWorkout(w, { anchor: START });
    const scored = findCandidates({
      graph,
      requirement: spatial.primarySegment!,
      anchor: START,
      limit: 60,
    }).map((c) => ({ ...c, elevation: profileFromGrid(c.path, grid) }));
    const topByScore = recommend(scored, spatial, { profile: "intervals", limit: 1 })[0]!.candidate.id;

    const res = await planSessionFromGraph({ graph, elevationGrid: grid, start: START, workout: w });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.venue!.candidateId).toBe(topByScore);
  });

  it("routes a plausible warm-up (bounded, non-trivial)", async () => {
    const res = await planSessionFromGraph({
      graph,
      elevationGrid: grid,
      start: START,
      workout: workout(FULL),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.warmup!.routedMeters).toBeGreaterThan(100);
    expect(res.value.warmup!.routedMeters).toBeLessThan(6000);
  });

  it("handles a workout with no warm-up / cool-down", async () => {
    const res = await planSessionFromGraph({
      graph,
      elevationGrid: grid,
      start: START,
      workout: workout([
        { kind: "interval", target: dist(400), repeat: 10, recovery: { target: dist(200) } },
      ]),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.warmup).toBeUndefined();
    expect(res.value.cooldown).toBeUndefined();
    expect(res.value.sections[0]!.kind).toBe("work");
    expect(res.value.sections.filter((s) => s.kind === "work")).toHaveLength(10);
  });
});

describe.skipIf(!HAS_DEV_FIXTURE)("planSessionsFromGraph — top distinct options", () => {
  it("returns up to 3 distinct venue options, best first", async () => {
    const res = await planSessionsFromGraph({
      graph,
      elevationGrid: grid,
      start: START,
      workout: workout(FULL),
      count: 3,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const plans = res.value;

    expect(plans.length).toBeGreaterThanOrEqual(1);
    expect(plans.length).toBeLessThanOrEqual(3);

    // distinct venues — different candidates, non-coincident start points
    const ids = plans.map((p) => p.venue!.candidateId);
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 0; i < plans.length; i++) {
      for (let j = i + 1; j < plans.length; j++) {
        expect(
          haversineMeters(plans[i]!.venue!.path[0]!, plans[j]!.venue!.path[0]!),
        ).toBeGreaterThan(0);
      }
    }

    // each option is internally valid
    for (const p of plans) {
      expect(p.sections.every((s, i) => s.sequence === i)).toBe(true);
      expect(p.sections.filter((s) => s.kind === "work")).toHaveLength(5);
      expect(p.totals.distanceMeters).toBeGreaterThan(0);
    }
  });

  it("option 1 is the same venue the single-plan entry point picks", async () => {
    const args = { graph, elevationGrid: grid, start: START, workout: workout(FULL) };
    const [many, one] = await Promise.all([
      planSessionsFromGraph({ ...args, count: 3 }),
      planSessionFromGraph(args),
    ]);
    expect(many.ok && one.ok).toBe(true);
    if (!many.ok || !one.ok) return;
    expect(many.value[0]!.venue!.candidateId).toBe(one.value.venue!.candidateId);
  });
});
