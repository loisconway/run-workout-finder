import {
  type RouteType,
  type SegmentRequirement,
  type SpatialRequirements,
  type Workout,
  type WorkoutStep,
  type LatLng,
  drivingStep,
} from "@/core";

/**
 * Translate a `Workout` into `SpatialRequirements` — "what kind of ground do we
 * need". This is the ONLY place the workout's intent is interpreted; candidate
 * search and scoring see only the output.
 *
 * Pure. No I/O. No AI.
 */

export interface TranslateOptions {
  anchor: LatLng;
  /** Override the default search radius, metres. */
  searchRadiusMeters?: number;
}

function stepMeters(step: WorkoutStep): number | undefined {
  return step.target.mode === "distance" ? step.target.distanceMeters : undefined;
}

/** Preferred candidate shapes per step kind, best-first. */
function acceptableTypesFor(step: WorkoutStep, lengthM: number): RouteType[] {
  if (step.kind === "interval") {
    // Short, fast reps: a straight is ideal, an out-and-back next, then loops.
    if (lengthM <= 600) return ["straight", "out_and_back", "loop", "repeated_circuit"];
    if (lengthM <= 1200) return ["straight", "loop", "out_and_back", "repeated_circuit"];
    return ["loop", "straight", "repeated_circuit", "out_and_back"];
  }
  if (step.kind === "tempo") return ["loop", "straight", "out_and_back", "repeated_circuit"];
  return ["loop", "out_and_back", "straight", "repeated_circuit"];
}

function toleranceFor(lengthM: number): number {
  // ±8%, floored at 40 m, capped at 250 m.
  return Math.min(250, Math.max(40, Math.round(lengthM * 0.08)));
}

function segmentRequirement(step: WorkoutStep): SegmentRequirement | undefined {
  const length = stepMeters(step);
  if (length === undefined) return undefined; // time-based steps handled in a later phase
  return {
    targetLengthMeters: length,
    toleranceMeters: toleranceFor(length),
    repetitions: step.repeat,
    acceptableTypes: acceptableTypesFor(step, length),
    // Reps want flat ground; steady/tempo tolerate a little more.
    maxAvgGradePercent: step.kind === "interval" ? 2 : 3.5,
    minSurface: "loose", // accept anything down to loose; unknown always ok
    maxTraffic: step.kind === "interval" ? "low" : "medium",
    prioritiseRepeatability: step.kind === "interval" && step.repeat >= 2,
  };
}

function sumByKinds(workout: Workout, kinds: WorkoutStep["kind"][]): number {
  let total = 0;
  for (const step of workout.steps) {
    if (!kinds.includes(step.kind)) continue;
    const m = stepMeters(step);
    if (m !== undefined) total += m * step.repeat;
  }
  return total;
}

export function translateWorkout(
  workout: Workout,
  options: TranslateOptions,
): SpatialRequirements {
  const driver = drivingStep(workout);
  const primarySegment = driver ? segmentRequirement(driver) : undefined;

  const warmupMeters = sumByKinds(workout, ["warmup"]);
  const cooldownMeters = sumByKinds(workout, ["cooldown"]);

  // Search radius: enough to contain the driving effort plus a margin, but at
  // least 800 m and at most 4 km.
  const driverLen = primarySegment?.targetLengthMeters ?? 0;
  const radius =
    options.searchRadiusMeters ??
    Math.min(4000, Math.max(800, Math.round(driverLen * 1.5 + 400)));

  return {
    anchor: options.anchor,
    searchRadiusMeters: radius,
    ...(primarySegment ? { primarySegment } : {}),
    warmupMeters,
    cooldownMeters,
  };
}
