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

/**
 * The dimensions the recommendation scorer weighs. Each produces a 0–1
 * sub-score (higher = better). `confidence` is NOT here — it is a separate
 * signal that shrinks the total, never a weighted contribution (missing data
 * lowers confidence, it does not make a route bad).
 *
 * Deliberately NOT collapsed: `execution` (composition cleanliness) vs
 * `length_fit` (raw distance proximity); `simplicity` (shape) vs
 * `interruptions` (stopping); `traffic` (exposure) vs `interruptions`;
 * `rep_shape` (turning 180° / running a tight bend *at speed*) vs `simplicity`
 * (a small circle is geometrically simple but bad to sprint round) and vs
 * `execution` (an out-and-back route run `direct` still reverses mid-rep);
 * `green_context` vs route quality.
 */
export type ScoringDimensionKey =
  | "execution"
  | "length_fit"
  | "flatness"
  | "simplicity"
  | "interruptions"
  | "rep_shape"
  | "traffic"
  | "surface"
  | "green_context"
  | "proximity"
  | "recovery";

export interface DimensionScore {
  key: ScoringDimensionKey;
  /** 0–1, higher is better. */
  subScore: number;
  /** This dimension's weight in the active profile. */
  weight: number;
  /** `subScore × weight` — the "+X" in the breakdown, before normalisation. */
  weightedPoints: number;
  /** Human-readable reason, referencing the raw values. */
  detail: string;
}

export interface CandidateScore {
  /** Name of the scoring profile used. */
  profile: string;
  /** 0–100 — weighted mean of the dimension sub-scores. */
  quality: number;
  /** 0–1 — how much of the assessment rests on present vs missing data. */
  confidence: number;
  confidenceDetail: string;
  /** 0–100 — `quality` after a small low-confidence shrink. The ranking key. */
  total: number;
  /** Every dimension, always in profile order — the inspectable breakdown. */
  dimensions: DimensionScore[];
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
  score: CandidateScore;
  reasons: Explanation[];
  /** Hard cautions (e.g. "crosses a main road twice"). Never legal blockers —
   *  legally-inaccessible ground is filtered out before scoring. */
  warnings: string[];
}
