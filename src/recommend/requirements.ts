import {
  type RecoverySpec,
  type RecoveryRequirement,
  type RouteType,
  type SegmentRequirement,
  type SpatialRequirements,
  type Workout,
  type WorkoutStep,
  type LatLng,
  ASSUMED_INTERVAL_PACE_SEC_PER_KM,
  ASSUMED_JOG_PACE_SEC_PER_KM,
  ASSUMED_WALK_PACE_SEC_PER_KM,
  drivingStep,
  resolveRecovery,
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

/** Rep length in metres — measured for a distance step, estimated for a time step. */
function repLength(step: WorkoutStep): { meters: number; isEstimate: boolean } {
  if (step.target.mode === "distance") {
    return { meters: step.target.distanceMeters, isEstimate: false };
  }
  // Time-based rep ("1 min hard"): estimate from an assumed hard pace so the
  // step has a spatial size at all. Flagged as an estimate.
  const meters = (step.target.durationSeconds / ASSUMED_INTERVAL_PACE_SEC_PER_KM) * 1000;
  return { meters: Math.round(meters), isEstimate: true };
}

/** Preferred candidate shapes per step kind, best-first. */
function acceptableTypesFor(step: WorkoutStep): RouteType[] {
  if (step.kind === "interval") {
    // Loop first (no turnaround), then a lapped circuit, then a straight long
    // enough to hold the whole rep, then an out-and-back (a 180° at speed every
    // rep). The `rep_shape` scoring dimension refines this — it demotes a loop
    // too tight to sprint round, and a straight too short not to shuttle.
    return ["loop", "repeated_circuit", "straight", "out_and_back"];
  }
  if (step.kind === "tempo") return ["loop", "straight", "out_and_back", "repeated_circuit"];
  return ["loop", "out_and_back", "straight", "repeated_circuit"];
}

function toleranceFor(lengthM: number, isEstimate: boolean): number {
  // ±8% (±18% for an estimated length), floored at 40 m, capped at 250/400 m.
  const pct = isEstimate ? 0.18 : 0.08;
  const cap = isEstimate ? 400 : 250;
  return Math.min(cap, Math.max(40, Math.round(lengthM * pct)));
}

function segmentRequirement(step: WorkoutStep): SegmentRequirement {
  const { meters, isEstimate } = repLength(step);
  return {
    targetLengthMeters: meters,
    lengthIsEstimate: isEstimate,
    toleranceMeters: toleranceFor(meters, isEstimate),
    repetitions: step.repeat,
    acceptableTypes: acceptableTypesFor(step),
    // Reps want flat ground; steady/tempo tolerate a little more.
    maxAvgGradePercent: step.kind === "interval" ? 2 : 3.5,
    minSurface: "loose", // accept anything down to loose; unknown always ok
    maxTraffic: step.kind === "interval" ? "low" : "medium",
    prioritiseRepeatability: step.kind === "interval" && step.repeat >= 2,
  };
}

function recoveryPaceSecPerKm(effort: RecoverySpec["effort"]): number {
  return effort === "walk" ? ASSUMED_WALK_PACE_SEC_PER_KM : ASSUMED_JOG_PACE_SEC_PER_KM;
}

function recoveryRequirement(rec: RecoverySpec | undefined): RecoveryRequirement | undefined {
  if (!rec) return undefined;
  const effort = rec.effort ?? "jog";

  if (rec.target.mode === "distance") {
    const d = rec.target.distanceMeters;
    return {
      source: "distance",
      approxDistanceMeters: d,
      distanceIsEstimate: false,
      effort,
      needsContinuousSpaceMeters: effort === "static" ? 0 : d,
    };
  }

  // Time-based recovery is really "keep moving for T"; the distance is only a
  // convenience for sizing continuous space.
  const secs = rec.target.durationSeconds;
  const est =
    effort === "static"
      ? 0
      : Math.round((secs / recoveryPaceSecPerKm(effort)) * 1000);
  return {
    source: "time",
    approxDistanceMeters: est,
    distanceIsEstimate: true,
    durationSeconds: secs,
    effort,
    needsContinuousSpaceMeters: est,
  };
}

function sumByKinds(workout: Workout, kinds: WorkoutStep["kind"][]): number {
  let total = 0;
  for (const step of workout.steps) {
    if (!kinds.includes(step.kind)) continue;
    if (step.target.mode === "distance") total += step.target.distanceMeters * step.repeat;
  }
  return total;
}

export function translateWorkout(
  workout: Workout,
  options: TranslateOptions,
): SpatialRequirements {
  const driver = drivingStep(workout);
  const primarySegment = driver ? segmentRequirement(driver) : undefined;
  const recovery = recoveryRequirement(resolveRecovery(workout, driver));

  const warmupMeters = sumByKinds(workout, ["warmup"]);
  const cooldownMeters = sumByKinds(workout, ["cooldown"]);

  const isRepeated = (driver?.repeat ?? 1) > 1;

  // Search radius: enough to contain one work → recovery cycle plus a margin,
  // but at least 800 m and at most 4 km.
  const cycleLen =
    (primarySegment?.targetLengthMeters ?? 0) +
    (recovery?.needsContinuousSpaceMeters ?? 0);
  const radius =
    options.searchRadiusMeters ??
    Math.min(4000, Math.max(800, Math.round(cycleLen * 1.5 + 400)));

  return {
    anchor: options.anchor,
    searchRadiusMeters: radius,
    ...(primarySegment ? { primarySegment } : {}),
    ...(recovery ? { recovery } : {}),
    cohesiveVenue: isRepeated,
    warmupMeters,
    cooldownMeters,
  };
}
