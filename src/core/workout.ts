/**
 * The structured Workout model. This is the *only* input the recommendation
 * engine understands. Natural-language parsing (a later phase, AI-backed)
 * produces this same shape and nothing downstream knows the difference.
 */

export type WorkoutStepKind =
  | "warmup"
  | "cooldown"
  | "interval" // the hard rep — the part that dictates the venue
  | "recovery" // jog/walk between reps
  | "steady" // continuous easy/steady running
  | "tempo"; // sustained sub-threshold effort

/** A step is either distance-based or time-based, never neither. */
export type StepTarget =
  | { mode: "distance"; distanceMeters: number }
  | { mode: "time"; durationSeconds: number };

export interface WorkoutStep {
  kind: WorkoutStepKind;
  target: StepTarget;
  /** Number of times this step repeats. 1 for a plain step. */
  repeat: number;
  /** Optional pace guidance, seconds per kilometre. */
  paceSecPerKm?: { min?: number; max?: number };
  note?: string;
}

export interface Workout {
  /** Ordered steps as the runner would perform them. */
  steps: WorkoutStep[];
  /** Where this Workout came from. Does not affect processing. */
  source: "structured" | "natural-language";
  /** Original text, when source is natural-language. */
  rawText?: string;
}

// --- Derived helpers (pure) ------------------------------------------------

export function stepDistanceMeters(step: WorkoutStep): number | undefined {
  return step.target.mode === "distance"
    ? step.target.distanceMeters * step.repeat
    : undefined;
}

/** Total distance if every step is distance-based; undefined otherwise. */
export function workoutDistanceMeters(workout: Workout): number | undefined {
  let total = 0;
  for (const step of workout.steps) {
    const d = stepDistanceMeters(step);
    if (d === undefined) return undefined;
    total += d;
  }
  return total;
}

/**
 * The step that determines what kind of place the runner needs: the interval
 * rep if there is one, otherwise the longest/most demanding continuous step.
 */
export function drivingStep(workout: Workout): WorkoutStep | undefined {
  const interval = workout.steps.find((s) => s.kind === "interval");
  if (interval) return interval;
  const continuous = workout.steps.filter(
    (s) => s.kind === "tempo" || s.kind === "steady",
  );
  return continuous[0];
}
