import type { LatLng } from "./geo";
import type { SurfaceQuality, TrafficExposure } from "./network";
import type { RouteCandidate, RouteType } from "./candidate";

/**
 * `SpatialRequirements` is the translation of a Workout into "what kind of
 * ground do we need". Candidate search and scoring operate ONLY on this — they
 * never see the Workout. Produced by `recommend/requirements`.
 */
export interface SegmentRequirement {
  /** Length of one rep, metres. */
  targetLengthMeters: number;
  /**
   * True when `targetLengthMeters` is estimated from an assumed pace (a
   * time-based rep, e.g. "1 min hard"). Downstream should not over-trust it.
   */
  lengthIsEstimate: boolean;
  /** Acceptable spread around the target, metres (e.g. ±60 m for an 800). */
  toleranceMeters: number;
  /** How many reps back to back. */
  repetitions: number;
  /** Route types that make sense for this step, best-first preference order. */
  acceptableTypes: RouteType[];
  /** Upper bound on average absolute gradient we'd call acceptable, percent. */
  maxAvgGradePercent: number;
  /** Worst surface we'd still accept. `unknown` is always accepted. */
  minSurface: SurfaceQuality;
  /** Worst traffic exposure we'd still accept. `unknown` is always accepted. */
  maxTraffic: TrafficExposure;
  /** Whether interruption-free reps matter a lot for this step. */
  prioritiseRepeatability: boolean;
}

/**
 * The spatial ask that recovery imposes on the venue. Recovery does NOT need
 * its own measured route — the abstraction is a *recovery-compatible venue*:
 * somewhere the runner can complete the work → recovery → work cycle without
 * leaving the venue or crossing a road.
 *
 * MODELLED NOW, deliberately not a major scoring dimension yet.
 */
export interface RecoveryRequirement {
  /** How the recovery was specified. */
  source: "distance" | "time";
  /** Explicit for distance; an estimate for time. Metres. */
  approxDistanceMeters: number;
  /** True when `approxDistanceMeters` is an estimate (time-based). */
  distanceIsEstimate: boolean;
  /** Raw duration, present for time-based recovery. */
  durationSeconds?: number;
  effort: "jog" | "walk" | "static";
  /**
   * Continuous runnable space the venue should provide for one recovery,
   * *beyond* the rep itself, without navigation or a road crossing. 0 for a
   * `static` rest.
   */
  needsContinuousSpaceMeters: number;
}

export interface SpatialRequirements {
  anchor: LatLng;
  /** How far from the anchor we're willing to look, metres. */
  searchRadiusMeters: number;
  /** The demanding step that dictates the venue, if any. */
  primarySegment?: SegmentRequirement;
  /** Recovery between reps, if the workout has any. */
  recovery?: RecoveryRequirement;
  /**
   * The runner wants to complete the whole session in one place without
   * re-navigating between reps. True for any repeated workout. Nudges the
   * engine toward loops / long clear stretches over isolated segments.
   */
  cohesiveVenue: boolean;
  /** Continuous easy running needed before/after, metres (0 if none). */
  warmupMeters: number;
  cooldownMeters: number;
}

/**
 * The continuous runnable space one work → recovery cycle ideally uses without
 * navigation: rep length + recovery space. Undefined when there is no recovery.
 * The recommendation engine will (later) compare this to a candidate's
 * `longestUninterruptedMeters` / loop continuation.
 */
export function sessionUnitMeters(
  req: SpatialRequirements,
): number | undefined {
  if (!req.primarySegment || !req.recovery) return undefined;
  return req.primarySegment.targetLengthMeters + req.recovery.needsContinuousSpaceMeters;
}

// --- Scoring --------------------------------------------------------------

export interface ScoreComponent {
  /** Stable key, e.g. "length_accuracy", "flatness", "traffic". */
  key: string;
  /** 0–1 sub-score. */
  score: number;
  /** Relative weight within the overall score. */
  weight: number;
  /** One-line, human-readable justification. */
  detail: string;
}

export interface ScoreBreakdown {
  /** 0–100, weighted combination of components. */
  overall: number;
  components: ScoreComponent[];
}

// --- Explanations -------------------------------------------------------

/**
 * Structured reasons. Rule-based generation fills these in first; a later
 * optional AI pass may rewrite `text` for tone. `code` stays stable for tests.
 */
export interface Explanation {
  code: string; // e.g. "flat_enough", "few_crossings", "slightly_short"
  kind: "positive" | "caveat";
  text: string;
}

// --- The recommendation --------------------------------------------------

export interface RouteRecommendation {
  candidate: RouteCandidate;
  score: ScoreBreakdown;
  /** Which requirement this candidate was matched against. */
  matchedAgainst: "primarySegment" | "wholeWorkout";
  reasons: Explanation[];
  /** Hard cautions (e.g. "crosses a main road twice"). Never legal blockers —
   *  legally-inaccessible ground is filtered out before scoring. */
  warnings: string[];
}

/** A scoring function: pure, candidate + requirement → components. */
export type RouteScorer = (
  candidate: RouteCandidate,
  requirement: SegmentRequirement,
) => ScoreComponent[];
