import { describe, expect, it } from "vitest";
import {
  type Workout,
  drivingStep,
  workoutDistanceMeters,
} from "./workout";

const intervalWorkout: Workout = {
  source: "structured",
  steps: [
    { kind: "warmup", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
    { kind: "interval", target: { mode: "distance", distanceMeters: 800 }, repeat: 5 },
    { kind: "cooldown", target: { mode: "distance", distanceMeters: 2000 }, repeat: 1 },
  ],
};

describe("workoutDistanceMeters", () => {
  it("sums distance-based steps including repeats", () => {
    expect(workoutDistanceMeters(intervalWorkout)).toBe(2000 + 800 * 5 + 2000);
  });

  it("is undefined when any step is time-based", () => {
    const w: Workout = {
      source: "structured",
      steps: [{ kind: "tempo", target: { mode: "time", durationSeconds: 1200 }, repeat: 1 }],
    };
    expect(workoutDistanceMeters(w)).toBeUndefined();
  });
});

describe("drivingStep", () => {
  it("picks the interval step when present", () => {
    expect(drivingStep(intervalWorkout)?.kind).toBe("interval");
  });

  it("falls back to a continuous effort", () => {
    const w: Workout = {
      source: "structured",
      steps: [
        { kind: "warmup", target: { mode: "distance", distanceMeters: 1000 }, repeat: 1 },
        { kind: "tempo", target: { mode: "distance", distanceMeters: 5000 }, repeat: 1 },
      ],
    };
    expect(drivingStep(w)?.kind).toBe("tempo");
  });
});
