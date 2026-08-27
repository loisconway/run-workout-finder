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

/**
 * How a candidate's repeatable unit composes into one interval rep.
 *
 * The "unit" is the thing the runner repeats: a loop's circuit, a straight's
 * length (run then jog back), an out-and-back's there-and-back distance. This
 * is descriptive analysis, not a score — the recommendation engine decides how
 * much an awkward lap count actually matters for a given workout.
 */
export interface RepetitionFit {
  /** Interval distance one rep should cover, metres. */
  targetPerRepMeters: number;
  /** The candidate's repeatable unit length, metres. */
  unitMeters: number;
  /** unit runs needed to cover one rep: `target / unit`. */
  lapsPerRep: number;
  /** Nearest whole number of laps (≥ 1). */
  nearestWholeLaps: number;
  /** Distance covered by `nearestWholeLaps` whole laps, metres. */
  wholeLapDistanceMeters: number;
  /**
   * Signed leftover to reach the target after whole laps, metres. Positive =
   * you'd need a partial lap to finish; negative = whole laps overshoot.
   */
  partialLapMeters: number;
  /** `|lapsPerRep − round(lapsPerRep)|`, 0 when it divides evenly. */
  lapRemainder: number;
  /** True when `lapsPerRep` is a whole number (within a small tolerance) ≥ 1. */
  cleanRepetition: boolean;
  /** Quick-read category. Thresholds are provisional. */
  quality: "exact" | "clean-multi-lap" | "slight-partial" | "awkward-partial" | "too-long";
}

/**
 * Geometric "how complicated is this route" analysis. Raw components plus a
 * provisional 0–1 composite — the composite's blend is NOT a tuned scoring
 * weight, just a rough summary for the diagnostic.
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
