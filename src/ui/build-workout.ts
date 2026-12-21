/**
 * Pure: turn structured-form values into the raw payload
 * `@/workout/parse-structured` accepts. No React, no I/O — unit-tested.
 */

export type SessionProfile = "intervals" | "tempo";

export interface WorkoutFormValues {
  /** One rep, metres. */
  repDistanceMeters: number;
  repCount: number;
  recoveryMode: "time" | "distance";
  /** Seconds when `recoveryMode` is "time", metres when "distance". */
  recoveryValue: number;
  /** 0 = no warm-up leg. */
  warmupMeters: number;
  /** 0 = no cool-down leg. */
  cooldownMeters: number;
  profile: SessionProfile;
}

export const DEFAULT_FORM_VALUES: WorkoutFormValues = {
  repDistanceMeters: 800,
  repCount: 5,
  recoveryMode: "time",
  recoveryValue: 60,
  warmupMeters: 2000,
  cooldownMeters: 2000,
  profile: "intervals",
};

export function buildWorkoutInput(v: WorkoutFormValues): unknown {
  const steps: unknown[] = [];

  if (v.warmupMeters > 0) {
    steps.push({
      kind: "warmup",
      target: { mode: "distance", distanceMeters: v.warmupMeters },
      repeat: 1,
    });
  }

  const workKind = v.profile === "tempo" ? "tempo" : "interval";
  const work: Record<string, unknown> = {
    kind: workKind,
    target: { mode: "distance", distanceMeters: v.repDistanceMeters },
    repeat: Math.max(1, v.repCount),
  };
  // Recovery only makes sense between reps of an interval set.
  if (workKind === "interval" && v.repCount > 1) {
    work["recovery"] = {
      target:
        v.recoveryMode === "time"
          ? { mode: "time", durationSeconds: v.recoveryValue }
          : { mode: "distance", distanceMeters: v.recoveryValue },
    };
  }
  steps.push(work);

  if (v.cooldownMeters > 0) {
    steps.push({
      kind: "cooldown",
      target: { mode: "distance", distanceMeters: v.cooldownMeters },
      repeat: 1,
    });
  }

  return { source: "structured", steps };
}
