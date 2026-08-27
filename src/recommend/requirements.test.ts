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

  it("prefers a straight venue for short reps, and prioritises repeatability", () => {
    const req = translateWorkout(classic5x800, { anchor });
    expect(req.primarySegment!.acceptableTypes[0]).toBe("straight");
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
