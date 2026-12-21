import { describe, expect, it } from "vitest";
import { parseWorkout } from "@/workout/parse-structured";
import { DEFAULT_FORM_VALUES, buildWorkoutInput, type WorkoutFormValues } from "./build-workout";

function parsed(v: WorkoutFormValues) {
  const r = parseWorkout(buildWorkoutInput(v));
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

describe("buildWorkoutInput", () => {
  it("defaults parse into warm-up + 5×800 (60 s recovery) + cool-down", () => {
    const w = parsed(DEFAULT_FORM_VALUES);
    expect(w.steps.map((s) => s.kind)).toEqual(["warmup", "interval", "cooldown"]);
    const interval = w.steps.find((s) => s.kind === "interval")!;
    expect(interval.repeat).toBe(5);
    expect(interval.recovery?.target).toEqual({ mode: "time", durationSeconds: 60 });
  });

  it("distance recovery", () => {
    const w = parsed({ ...DEFAULT_FORM_VALUES, recoveryMode: "distance", recoveryValue: 200 });
    const interval = w.steps.find((s) => s.kind === "interval")!;
    expect(interval.recovery?.target).toEqual({ mode: "distance", distanceMeters: 200 });
  });

  it("omits warm-up / cool-down steps when their distance is 0", () => {
    const w = parsed({ ...DEFAULT_FORM_VALUES, warmupMeters: 0, cooldownMeters: 0 });
    expect(w.steps.map((s) => s.kind)).toEqual(["interval"]);
  });

  it("a single rep has no recovery", () => {
    const w = parsed({ ...DEFAULT_FORM_VALUES, repCount: 1 });
    expect(w.steps.find((s) => s.kind === "interval")!.recovery).toBeUndefined();
  });

  it("tempo profile → a tempo step, no recovery", () => {
    const w = parsed({ ...DEFAULT_FORM_VALUES, profile: "tempo", repCount: 1 });
    expect(w.steps.map((s) => s.kind)).toContain("tempo");
    expect(w.steps.some((s) => s.kind === "interval")).toBe(false);
  });
});
