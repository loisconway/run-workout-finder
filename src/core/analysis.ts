import type { GradeBand } from "./units";

/**
 * Route-analysis outputs. Everything here is derived from approximate
 * geographic data and is reported with deliberate, honest imprecision.
 */

export interface ElevationProfile {
  /** Cumulative distance at each sample, metres. */
  distancesMeters: number[];
  /** Elevation at each sample, metres. Already smoothed; treat as approximate. */
  elevationsMeters: number[];

  /** Total climb over one repetition, metres (rounded for display upstream). */
  gainMeters: number;
  lossMeters: number;

  /**
   * Flatness as a RANGE, not a point value. e.g. { band: "flat", minPercent:
   * 0, maxPercent: 1.4 } — "somewhere between level and barely uphill".
   */
  gradient: {
    band: GradeBand;
    /** Approximate average absolute grade over the segment, percent. */
    avgAbsPercent: number;
    /** Plausible spread around that average given data resolution, percent. */
    uncertaintyPercent: number;
  };

  /** Confidence in the elevation data for this area. */
  quality: "modelled" | "sparse" | "unknown";
}

/** Quick-read category for how well an execution strategy fits. Provisional. */
export type RepetitionQuality =
  | "exact"
  | "clean-multi-lap"
  | "slight-partial"
  | "awkward-partial"
  | "too-long";

/** A concrete way to physically run ONE rep on this candidate. */
export type ExecutionStrategyKind =
  | "direct" // run the route once (it is ~ the target, or you stop at the target)
  | "multi_lap" // run N whole laps of a loop
  | "out_and_back" // run out to a turnaround and back
  | "partial_lap"; // run part of a loop that is longer than the target

export interface ExecutionStrategy {
  kind: ExecutionStrategyKind;
  /** Whole repeats of the candidate's unit this strategy runs. */
  unitRepeats: number;
  /** Distance actually run for one rep under this strategy, metres. */
  coveredMeters: number;
  /** `coveredMeters − target`, signed. Near 0 is ideal. */
  deviationMeters: number;
  /** Extra distance beyond whole units needed to hit the target (0 when clean). */
  partialMeters: number;
  quality: RepetitionQuality;
  /** One-line human description, e.g. "2 laps of the 405 m loop". */
  summary: string;
}

/**
 * How the requested repetition could be executed on this candidate. Descriptive
 * analysis, not a score — the recommendation engine decides how much an awkward
 * composition actually matters for a given workout.
 *
 * The "unit" is what the runner repeats: a loop's circuit, an out-and-back's
 * there-and-back distance, a straight's length.
 */
export interface WorkoutExecution {
  /** Interval distance one rep should cover, metres. */
  targetPerRepMeters: number;
  /** The candidate's repeatable unit length, metres. */
  unitMeters: number;
  /** Raw unit runs to cover one rep: `target / unit`. */
  unitsPerRep: number;
  /** All plausible ways to run one rep here, best-first. Always ≥ 1 entry. */
  strategies: ExecutionStrategy[];
  /** `strategies[0]` — the best composition. */
  best: ExecutionStrategy;
}

/**
 * Longest stretch of a rep the runner covers without a meaningful interruption
 * (a road crossing, a mapped crossing, or — softly — a busy junction). NOT
 * exact: it uses graph topology, which under-reports some real interruptions
 * and over-reports others. Included so "2 junctions near the end" and "a
 * junction every 150 m" are not treated as equivalent.
 */
export interface InterruptionProfile {
  /** Break points along one rep (road crossings + mapped crossings). */
  interruptionCount: number;
  /** Longest gap between consecutive break points (incl. start/end), metres. */
  longestUninterruptedMeters: number;
  /** Mean gap = repDistance / (interruptionCount + 1), metres. */
  meanUninterruptedMeters: number;
  /** Fraction of the rep inside its single longest uninterrupted stretch. */
  longestUninterruptedFraction: number;
}

/**
 * Geometric "how complicated is this route" analysis. Raw components, some
 * spacing/severity measures, plus a provisional 0–1 composite — the composite's
 * blend is NOT a tuned scoring weight, just a rough summary for the diagnostic.
 */
export interface RouteComplexity {
  /** Direction changes > ~45° along one rep. */
  turns: number;
  /** Direction changes > ~90° along one rep. */
  sharpTurns: number;
  /** Graph junctions passed through. */
  junctions: number;
  /** Junctions where a road actually cuts the running line (inferred crossings). */
  roadCrossings: number;
  /** Turns per 100 m — density, comparable across route lengths. */
  turnsPer100m: number;
  /** Mean direction change at the vertices that count as turns, degrees. */
  meanTurnSeverityDeg: number;
  /**
   * Smallest gap between consecutive "features" (turns + junctions + crossings)
   * along the rep, metres. Small = features bunched together (worse rhythm than
   * the same count spread evenly). `repDistance` when there are < 2 features.
   */
  tightestFeatureSpacingMeters: number;
  /**
   * 0 = perfectly regular (a straight line, or a circular loop), 1 = very
   * irregular. For open routes: 1 − (end-to-end / path length). For loops:
   * 1 − Polsby–Popper compactness.
   */
  irregularity: number;
  /** Provisional 0 (trivial) … 1 (convoluted) composite. Blend is not tuned. */
  score: number;
}

/** Analysis of how well a piece of ground suits *repeated* efforts. */
export interface RepeatabilityAnalysis {
  /** 0–1. Higher = fewer interruptions, cleaner reps. */
  score: number;
  crossingsPerKm: number;
  turnsPerKm: number;
  /** True if reps would be broken up by traffic-controlled crossings. */
  hasControlledCrossings: boolean;
  notes: string[];
}
