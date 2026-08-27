import type { BBox } from "./geo";

/**
 * A regular lat/lng grid of terrain-model elevation samples covering an area.
 * Deliberately coarse — the underlying model is ~30 m and noisy, and we only
 * ever report banded / rounded figures from it.
 *
 * `elevations` is row-major, `rows × cols`, row 0 at `bbox.south`, col 0 at
 * `bbox.west`. `null` where the model has no value.
 */
export interface ElevationGrid {
  bbox: BBox;
  rows: number;
  cols: number;
  /** Nominal sample spacing, metres (for provenance/logging only). */
  spacingMeters: number;
  /** row-major, length `rows * cols`. */
  elevations: Array<number | null>;
  /** e.g. "opentopodata:aster30m". */
  source: string;
}
