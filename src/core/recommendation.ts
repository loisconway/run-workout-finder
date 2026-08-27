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

export interface SpatialRequirements {
  anchor: LatLng;
  /** How far from the anchor we're willing to look, metres. */
  searchRadiusMeters: number;
  /** The demanding step that dictates the venue, if any. */
  primarySegment?: SegmentRequirement;
  /** Continuous easy running needed before/after, metres (0 if none). */
  warmupMeters: number;
  cooldownMeters: number;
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
