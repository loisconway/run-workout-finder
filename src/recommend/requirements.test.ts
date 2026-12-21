import { describe, expect, it } from "vitest";
import type { Workout } from "@/core";
import { translateWorkout } from "./requirements";

const anchor = { lat: 52.2, lng: 0.1 };

const classic5x800: Workout = {
  source: "structured",
  steps: [
    { kind: "warmup", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
    { kind: "interval", target: { mode: "distance", distanceMeters: 800 }, repeat: 5 },
    { kind: "cooldown", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
  ],
};

describe("translateWorkout", () => {
  it("derives a primary segment from the interval step", () => {
    const req = translateWorkout(classic5x800, { anchor });
    expect(req.primarySegment).toBeDefined();
    expect(req.primarySegment!.targetLengthMeters).toBe(800);
    expect(req.primarySegment!.repetitions).toBe(5);
  });

  it("prefers a loop venue for reps (no turnaround), then straight before out-and-back", () => {
    const req = translateWorkout(classic5x800, { anchor });
    const types = req.primarySegment!.acceptableTypes;
    expect(types[0]).toBe("loop");
    expect(types.indexOf("straight")).toBeLessThan(types.indexOf("out_and_back"));
    expect(req.primarySegment!.prioritiseRepeatability).toBe(true);
  });

  it("keeps tolerance sane (±8%, clamped)", () => {
    const req = translateWorkout(classic5x800, { anchor });
    expect(req.primarySegment!.toleranceMeters).toBe(64);
  });

  it("carries warm-up and cool-down distances", () => {
    const req = translateWorkout(classic5x800, { anchor });
    expect(req.warmupMeters).toBe(2000);
    expect(req.cooldownMeters).toBe(2000);
  });

  it("chooses a search radius that contains the effort, within bounds", () => {
    const req = translateWorkout(classic5x800, { anchor });
    expect(req.searchRadiusMeters).toBeGreaterThanOrEqual(800);
    expect(req.searchRadiusMeters).toBeLessThanOrEqual(4000);
  });

  it("respects an explicit radius override", () => {
    const req = translateWorkout(classic5x800, { anchor, searchRadiusMeters: 1234 });
    expect(req.searchRadiusMeters).toBe(1234);
  });

  it("handles a plain tempo workout with no interval step", () => {
    const tempo: Workout = {
      source: "structured",
      steps: [{ kind: "tempo", target: { mode: "distance", distanceMeters: 5000 }, repeat: 1 }],
    };
    const req = translateWorkout(tempo, { anchor });
    expect(req.primarySegment!.acceptableTypes[0]).toBe("loop");
  });
});

// --- recovery -----------------------------------------------------------

function intervalWorkout(
  repMeters: number,
  repeat: number,
  recovery: Workout["steps"][number]["recovery"],
): Workout {
  return {
    source: "structured",
    steps: [{ kind: "interval", target: { mode: "distance", distanceMeters: repMeters }, repeat, recovery }],
  };
}

describe("translateWorkout — recovery", () => {
  it("A. 5×800, 1 min recovery → estimated recovery space, is an estimate", () => {
    const req = translateWorkout(
      intervalWorkout(800, 5, { target: { mode: "time", durationSeconds: 60 } }),
      { anchor },
    );
    expect(req.recovery!.source).toBe("time");
    expect(req.recovery!.distanceIsEstimate).toBe(true);
    expect(req.recovery!.durationSeconds).toBe(60);
    // 60 s at ~7:00/km ≈ 140 m.
    expect(req.recovery!.needsContinuousSpaceMeters).toBeGreaterThan(100);
    expect(req.recovery!.needsContinuousSpaceMeters).toBeLessThan(200);
    expect(req.cohesiveVenue).toBe(true);
  });

  it("B. 5×800, 200 m recovery → explicit, not an estimate", () => {
    const req = translateWorkout(
      intervalWorkout(800, 5, { target: { mode: "distance", distanceMeters: 200 } }),
      { anchor },
    );
    expect(req.recovery!.source).toBe("distance");
    expect(req.recovery!.distanceIsEstimate).toBe(false);
    expect(req.recovery!.needsContinuousSpaceMeters).toBe(200);
  });

  it("a static recovery needs no extra runnable space", () => {
    const req = translateWorkout(
      intervalWorkout(400, 8, { target: { mode: "time", durationSeconds: 90 }, effort: "static" }),
      { anchor },
    );
    expect(req.recovery!.needsContinuousSpaceMeters).toBe(0);
  });

  it("E. 20 min tempo → no recovery, not a cohesive-venue session", () => {
    const req = translateWorkout(
      {
        source: "structured",
        steps: [{ kind: "tempo", target: { mode: "time", durationSeconds: 1200 }, repeat: 1 }],
      },
      { anchor },
    );
    expect(req.recovery).toBeUndefined();
    expect(req.cohesiveVenue).toBe(false);
  });

  it("F. 10×1 min hard / 1 min easy → estimated rep length flagged, recovery present", () => {
    const fartlek: Workout = {
      source: "structured",
      steps: [
        {
          kind: "interval",
          target: { mode: "time", durationSeconds: 60 },
          repeat: 10,
          recovery: { target: { mode: "time", durationSeconds: 60 } },
        },
      ],
    };
    const req = translateWorkout(fartlek, { anchor });
    expect(req.primarySegment).toBeDefined();
    expect(req.primarySegment!.lengthIsEstimate).toBe(true);
    expect(req.primarySegment!.targetLengthMeters).toBeGreaterThan(150);
    expect(req.recovery!.source).toBe("time");
  });
});
