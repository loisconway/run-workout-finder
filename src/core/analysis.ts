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
