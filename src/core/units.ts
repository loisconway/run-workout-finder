/**
 * Rounding helpers used when presenting approximate geographic data.
 *
 * Elevation and gradient figures come from coarse terrain models (~30 m grid).
 * We deliberately never present them at false precision — see
 * `roundElevationM` and `gradeBand`.
 */

export function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/** Distances are meaningful to about the nearest 5 m for running routes. */
export function roundDistanceM(metres: number): number {
  return roundTo(metres, 5);
}

/** Elevation from SRTM/ASTER-class data is not trustworthy below ~5 m. */
export function roundElevationM(metres: number): number {
  return roundTo(metres, 5);
}

/**
 * A qualitative flatness band. We never claim an exact gradient; we report the
 * band plus an approximate range.
 */
export type GradeBand = "flat" | "gentle" | "moderate" | "steep";

export function gradeBand(avgAbsGradePercent: number): GradeBand {
  const g = Math.abs(avgAbsGradePercent);
  if (g < 1.5) return "flat";
  if (g < 4) return "gentle";
  if (g < 8) return "moderate";
  return "steep";
}

/** Clamp a number into [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
