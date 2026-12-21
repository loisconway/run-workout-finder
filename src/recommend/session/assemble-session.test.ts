import { describe, expect, it } from "vitest";
import type { LatLng, RoutePlan } from "@/core";
import { parseWorkout } from "@/workout/parse-structured";
import { computeExecution } from "@/analysis/candidates/execution";
import { translateWorkout } from "@/recommend/requirements";
import { makeCandidate } from "@test/fixtures/candidates";
import { pt } from "@test/fixtures/synthetic";
import { assembleSession } from "./assemble-session";

const START: LatLng = { lat: 51.5, lng: -0.1 };

const dist = (distanceMeters: number) => ({ mode: "distance" as const, distanceMeters });
const time = (durationSeconds: number) => ({ mode: "time" as const, durationSeconds });

function build(steps: unknown[]) {
  const parsed = parseWorkout({ source: "structured", steps });
  if (!parsed.ok) throw new Error(parsed.error.message);
  return { workout: parsed.value, spatial: translateWorkout(parsed.value, { anchor: START }) };
}

/** A straight polyline `meters` long from the origin, `n` segments. */
function line(n: number, meters: number): LatLng[] {
  return Array.from({ length: n + 1 }, (_, i) => pt((i * meters) / n, 0));
}
const loop400: LatLng[] = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100), pt(0, 0)];

function route(meters: number): RoutePlan {
  return {
    path: [pt(0, 0), pt(meters, 0)],
    distanceMeters: meters,
    estimatedDurationSeconds: Math.round((meters / 1000) * 420),
  };
}

describe("assembleSession", () => {
  it("5 × 800 m straight, 200 m recovery, 2 km WU/CD → ordered contiguous sections + honest totals", () => {
    const { workout, spatial } = build([
      { kind: "warmup", target: dist(2000), repeat: 1 },
      { kind: "interval", target: dist(800), repeat: 5, recovery: { target: dist(200) } },
      { kind: "cooldown", target: dist(2000), repeat: 1 },
    ]);
    const candidate = makeCandidate({ id: "v", type: "straight", path: line(8, 810), distanceMeters: 810 });

    const res = assembleSession({
      workout,
      spatial,
      start: START,
      candidate,
      warmupRoute: route(1987),
      cooldownRoute: route(2034),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const plan = res.value;

    expect(plan.sections.map((s) => s.kind)).toEqual([
      "warmup",
      "work", "recovery", "work", "recovery", "work", "recovery", "work", "recovery", "work",
      "cooldown",
    ]);
    expect(plan.sections.map((s) => s.sequence)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    // 1987 (routed WU) + 5·800 + 4·200 + 2034 (routed CD)
    expect(plan.totals.distanceMeters).toBe(1987 + 4000 + 800 + 2034);
    expect(plan.totals.distanceHasEstimates).toBe(false);
    expect(plan.endIsStart).toBe(true);
    expect(plan.warmup).toMatchObject({ requestedMeters: 2000, routedMeters: 1987 });
    expect(plan.cooldown).toMatchObject({ requestedMeters: 2000, routedMeters: 2034 });
    expect(plan.venue?.type).toBe("straight");
    expect(plan.geometry.length).toBeGreaterThan(0);
    // rep 1 is fresh ground; rep 2 retraces it
    expect(plan.sections[1]!.retracesPreviousGeometry).toBe(false);
    expect(plan.sections[3]!.retracesPreviousGeometry).toBe(true);
  });

  it("400 m loop run twice per rep counts 800 m of running, not 400 — and does not double-count geometry", () => {
    const { workout, spatial } = build([
      { kind: "interval", target: dist(800), repeat: 3, recovery: { target: time(60) } },
    ]);
    const candidate = makeCandidate({
      id: "loop",
      type: "loop",
      path: loop400,
      distanceMeters: 400,
      execution: computeExecution("loop", 400, 800),
    });

    const res = assembleSession({ workout, spatial, start: START, candidate });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const plan = res.value;

    const work = plan.sections.filter((s) => s.kind === "work");
    expect(work).toHaveLength(3);
    expect(work[0]!.distanceMeters).toBe(800); // 2 laps of the 400 m loop
    expect(work[0]!.retracesPreviousGeometry).toBe(true); // re-covers the ring within the rep
    expect(work[0]!.geometry.length).toBeGreaterThan(loop400.length);

    const recoverySpace = plan.sections.find((s) => s.kind === "recovery")!.distanceMeters;
    expect(plan.totals.distanceMeters).toBe(3 * 800 + 2 * recoverySpace);
    expect(plan.totals.distanceHasEstimates).toBe(true); // time-based recovery
    expect(plan.warmup).toBeUndefined();
  });

  it("an out-and-back venue already contains its return — the rep is not doubled", () => {
    const { workout, spatial } = build([
      { kind: "interval", target: dist(800), repeat: 4, recovery: { target: dist(100) } },
    ]);
    const candidate = makeCandidate({
      id: "oab",
      type: "out_and_back",
      path: [...line(4, 400), ...line(4, 400).reverse()],
      distanceMeters: 800,
      execution: computeExecution("out_and_back", 800, 800),
    });

    const res = assembleSession({ workout, spatial, start: START, candidate });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const work = res.value.sections.filter((s) => s.kind === "work");
    expect(work).toHaveLength(4);
    expect(work[0]!.distanceMeters).toBe(800);
    expect(res.value.sections.filter((s) => s.kind === "recovery")).toHaveLength(3);
  });

  it("a static recovery adds time but no distance or geometry", () => {
    const { workout, spatial } = build([
      { kind: "interval", target: dist(800), repeat: 5, recovery: { target: time(90), effort: "static" } },
    ]);
    const candidate = makeCandidate({ id: "v", type: "straight", path: line(8, 800), distanceMeters: 800 });

    const res = assembleSession({ workout, spatial, start: START, candidate });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const plan = res.value;
    const rec = plan.sections.filter((s) => s.kind === "recovery");
    expect(rec).toHaveLength(4);
    expect(rec[0]!.distanceMeters).toBe(0);
    expect(rec[0]!.geometry).toHaveLength(1);
    expect(rec[0]!.estimatedDurationSeconds).toBe(90);
    expect(plan.totals.movingDistanceMeters).toBe(5 * 800);
  });

  it("a time-based rep is flagged as an estimate and keeps its target duration", () => {
    const { workout, spatial } = build([
      { kind: "interval", target: time(60), repeat: 4, recovery: { target: time(60) } },
    ]);
    const candidate = makeCandidate({ id: "v", type: "straight", path: line(4, 240), distanceMeters: 240 });

    const res = assembleSession({ workout, spatial, start: START, candidate });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const work = res.value.sections.find((s) => s.kind === "work")!;
    expect(work.distanceIsEstimate).toBe(true);
    expect(work.estimatedDurationSeconds).toBe(60);
    expect(res.value.totals.distanceHasEstimates).toBe(true);
  });

  it("a workout with no warm-up starts at the first rep", () => {
    const { workout, spatial } = build([
      { kind: "interval", target: dist(400), repeat: 3, recovery: { target: dist(200) } },
    ]);
    const candidate = makeCandidate({ id: "v", type: "straight", path: line(4, 400), distanceMeters: 400 });
    const res = assembleSession({ workout, spatial, start: START, candidate });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.warmup).toBeUndefined();
    expect(res.value.sections[0]!.kind).toBe("work");
  });

  it("honours a distinct finish location", () => {
    const { workout, spatial } = build([
      { kind: "warmup", target: dist(1000), repeat: 1 },
      { kind: "interval", target: dist(800), repeat: 5, recovery: { target: dist(200) } },
      { kind: "cooldown", target: dist(3000), repeat: 1 },
    ]);
    const end = pt(2000, 2000);
    const candidate = makeCandidate({ id: "v", type: "straight", path: line(8, 800), distanceMeters: 800 });
    const res = assembleSession({
      workout,
      spatial,
      start: START,
      end,
      candidate,
      warmupRoute: route(980),
      cooldownRoute: route(3100),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.endIsStart).toBe(false);
    expect(res.value.end).toEqual(end);
    expect(res.value.cooldown?.to).toEqual(end);
    // asymmetric legs are fine
    expect(res.value.warmup?.routedMeters).toBe(980);
    expect(res.value.cooldown?.routedMeters).toBe(3100);
  });
});
