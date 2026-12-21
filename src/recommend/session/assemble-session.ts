import {
  type LatLng,
  type Path,
  type Result,
  type RouteCandidate,
  type RoutePlan,
  type SessionEffort,
  type SessionPlan,
  type SessionRouteLeg,
  type SessionSection,
  type SpatialRequirements,
  type Workout,
  type WorkoutStep,
  ASSUMED_INTERVAL_PACE_SEC_PER_KM,
  ASSUMED_JOG_PACE_SEC_PER_KM,
  ASSUMED_WALK_PACE_SEC_PER_KM,
  OSM_ATTRIBUTION,
  appError,
  drivingStep,
  err,
  ok,
  sessionTotals,
  stitchPaths,
} from "@/core";
import { reversePath, truncatePath } from "@/analysis/geometry/path";

/**
 * Turn a scored `RouteCandidate` into a complete `SessionPlan` — the runnable
 * session, not a venue. Pure and synchronous: warm-up / cool-down routes are
 * computed by the caller (the session planner) and passed in.
 *
 * Distance accounting is deliberate (see `docs/session-plan.md`):
 *  - warm-up / cool-down use the *routed* distance, never the request or a radius
 *  - work uses `execution.coveredMeters` per rep (a 400 m loop × 2 → 800 m; an
 *    out-and-back already contains its return)
 *  - recovery is `(reps − 1) × recovery space` (0 for a static rest)
 *  - the venue line is emitted once per rep, so shared ground is never double
 *    counted; `retracesPreviousGeometry` marks reused line for the renderer
 */
export interface AssembleSessionInput {
  workout: Workout;
  spatial: SpatialRequirements;
  start: LatLng;
  end?: LatLng;
  candidate: RouteCandidate;
  /** Routed warm-up (start → venue). Omit when the workout has no warm-up. */
  warmupRoute?: RoutePlan;
  /** Routed cool-down (venue → end). Omit when the workout has no cool-down. */
  cooldownRoute?: RoutePlan;
  /** Attribution to stamp on the plan. Defaults to the OSM notice. */
  attribution?: string;
}

export function assembleSession(input: AssembleSessionInput): Result<SessionPlan> {
  const { workout, spatial, start, candidate } = input;
  const seg = spatial.primarySegment;
  if (!seg) {
    return err(appError("invalid_input", "cannot build a session without a primary segment"));
  }

  const end = input.end ?? start;
  const endIsStart = !input.end;
  const driver = drivingStep(workout);
  const reps = Math.max(1, seg.repetitions);
  const exec = candidate.execution.best;

  // --- rep sizing ------------------------------------------------------
  const repDistance = exec.coveredMeters;
  const repIsEstimate = seg.lengthIsEstimate;
  const repDurationSeconds =
    driver?.target.mode === "time"
      ? driver.target.durationSeconds
      : Math.round((repDistance / 1000) * ASSUMED_INTERVAL_PACE_SEC_PER_KM);
  const workEffort = effortForStep(driver);

  // --- recovery sizing ------------------------------------------------
  const rec = spatial.recovery;
  const recDistance = rec ? Math.max(0, Math.round(rec.needsContinuousSpaceMeters)) : 0;
  const recIsEstimate = rec?.distanceIsEstimate ?? false;
  const recEffort: SessionEffort = rec?.effort === "walk" ? "walk" : "jog";
  const recDurationSeconds = rec
    ? rec.durationSeconds ??
      Math.round(
        (recDistance / 1000) *
          (recEffort === "walk" ? ASSUMED_WALK_PACE_SEC_PER_KM : ASSUMED_JOG_PACE_SEC_PER_KM),
      )
    : 0;

  // --- ordered sections ----------------------------------------------
  const ordered: Array<Omit<SessionSection, "sequence">> = [];
  let warmup: SessionRouteLeg | undefined;
  let cooldown: SessionRouteLeg | undefined;

  if (input.warmupRoute) {
    warmup = leg(input.warmupRoute, spatial.warmupMeters, start, candidate.startPoint);
    ordered.push({
      kind: "warmup",
      label: "Warm-up",
      geometry: input.warmupRoute.path,
      distanceMeters: input.warmupRoute.distanceMeters,
      estimatedDurationSeconds: input.warmupRoute.estimatedDurationSeconds,
      distanceIsEstimate: false,
      retracesPreviousGeometry: false,
      effort: "easy",
    });
  }

  const oneRepGeometry = repGeometry(candidate, exec.kind, repDistance, seg.targetLengthMeters);
  for (let i = 1; i <= reps; i++) {
    ordered.push({
      kind: "work",
      label: `Rep ${i} of ${reps}`,
      geometry: oneRepGeometry,
      distanceMeters: Math.round(repDistance),
      estimatedDurationSeconds: repDurationSeconds,
      distanceIsEstimate: repIsEstimate,
      // Reps 2+ retrace rep 1's line; a multi-lap / out-and-back rep also
      // re-covers ground within the rep.
      retracesPreviousGeometry: i > 1 || execReusesGround(exec.kind),
      effort: workEffort,
      repIndex: i,
    });

    if (i < reps && rec) {
      ordered.push({
        kind: "recovery",
        label: `Recovery ${i}`,
        geometry: recoveryGeometry(candidate, oneRepGeometry, recDistance),
        distanceMeters: recDistance,
        estimatedDurationSeconds: recDurationSeconds,
        distanceIsEstimate: recIsEstimate,
        retracesPreviousGeometry: true,
        effort: recEffort,
        repIndex: i,
      });
    }
  }

  if (input.cooldownRoute) {
    cooldown = leg(input.cooldownRoute, spatial.cooldownMeters, candidate.endPoint, end);
    ordered.push({
      kind: "cooldown",
      label: "Cool-down",
      geometry: input.cooldownRoute.path,
      distanceMeters: input.cooldownRoute.distanceMeters,
      estimatedDurationSeconds: input.cooldownRoute.estimatedDurationSeconds,
      distanceIsEstimate: false,
      retracesPreviousGeometry: false,
      effort: "easy",
    });
  }

  const sections: SessionSection[] = ordered.map((s, i) => ({ ...s, sequence: i }));
  const totals = sessionTotals(sections);
  const geometry = stitchPaths(sections.map((s) => s.geometry));

  return ok({
    workout,
    start,
    end,
    endIsStart,
    ...(warmup ? { warmup } : {}),
    ...(cooldown ? { cooldown } : {}),
    venue: {
      candidateId: candidate.id,
      type: candidate.type,
      unitMeters: Math.round(candidate.distanceMeters),
      repetitions: reps,
      execution: exec,
      path: candidate.path,
      ...(candidate.greenSpace?.name ? { greenSpaceName: candidate.greenSpace.name } : {}),
    },
    sections,
    totals,
    geometry,
    attribution: input.attribution ?? OSM_ATTRIBUTION,
  });
}

// --- helpers -----------------------------------------------------------

function leg(
  route: RoutePlan,
  requestedMeters: number,
  from: LatLng,
  to: LatLng,
): SessionRouteLeg {
  return {
    requestedMeters: Math.round(requestedMeters),
    routedMeters: route.distanceMeters,
    estimatedDurationSeconds: route.estimatedDurationSeconds,
    geometry: route.path,
    from,
    to,
  };
}

function effortForStep(step: WorkoutStep | undefined): SessionEffort {
  switch (step?.kind) {
    case "tempo":
      return "tempo";
    case "steady":
      return "steady";
    case "interval":
      return "hard";
    default:
      return "hard";
  }
}

/** An execution that re-covers ground inside a single rep. */
function execReusesGround(kind: RouteCandidate["execution"]["best"]["kind"]): boolean {
  return kind === "multi_lap" || kind === "out_and_back";
}

/** Geometry for ONE repetition, derived from the candidate's unit geometry. */
function repGeometry(
  candidate: RouteCandidate,
  kind: RouteCandidate["execution"]["best"]["kind"],
  repDistance: number,
  targetLengthMeters: number,
): Path {
  const unit = candidate.path;
  if (unit.length < 2) return unit;

  if (kind === "multi_lap") {
    const laps = Math.max(1, candidate.execution.best.unitRepeats);
    const parts: Path[] = [];
    for (let i = 0; i < laps; i++) {
      // A straight shuttle alternates direction; a loop repeats the same ring.
      parts.push(candidate.type === "loop" || i % 2 === 0 ? unit : reversePath(unit));
    }
    return stitchPaths(parts);
  }

  if (kind === "out_and_back") {
    const outLeg = truncatePath(unit, targetLengthMeters / 2);
    return stitchPaths([outLeg, reversePath(outLeg)]);
  }

  if (kind === "partial_lap") {
    return truncatePath(unit, repDistance);
  }

  // direct: run the unit as-is (an out-and-back candidate's path already
  // contains its return; a straight/loop is one pass).
  return unit;
}

/**
 * Geometry for one recovery. The runner does not navigate — they jog back along
 * the rep line (straight / out-and-back) or keep going round (loop). Always a
 * retrace. Zero distance → a point at the rep end (a static rest).
 */
function recoveryGeometry(
  candidate: RouteCandidate,
  repGeom: Path,
  recDistance: number,
): Path {
  const end = repGeom[repGeom.length - 1] ?? candidate.endPoint;
  if (recDistance <= 0 || repGeom.length < 2) return [end];

  if (candidate.type === "loop") {
    // Keep running round: the first `recDistance` of the loop from its start.
    return truncatePath(candidate.path, recDistance);
  }
  // Jog back toward the start along the line just run.
  return truncatePath(reversePath(repGeom), recDistance);
}
