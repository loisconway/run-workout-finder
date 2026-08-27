import {
  type ElevationGrid,
  type ElevationProfile,
  type LatLng,
  type Path,
  clamp,
} from "@/core";
import { buildElevationProfile } from "./profile";

/**
 * Sample a coarse `ElevationGrid` along a path, one value per vertex. Bilinear
 * interpolation between the four surrounding grid cells; falls back to the
 * nearest known corner, then `null`. Pure.
 */
export function sampleElevationGrid(
  path: Path,
  grid: ElevationGrid,
): Array<number | null> {
  return path.map((p) => sampleAt(p, grid));
}

function sampleAt(p: LatLng, grid: ElevationGrid): number | null {
  const { bbox, rows, cols, elevations } = grid;
  if (rows < 1 || cols < 1) return null;

  const fr =
    rows === 1
      ? 0
      : clamp(
          ((p.lat - bbox.south) / (bbox.north - bbox.south)) * (rows - 1),
          0,
          rows - 1,
        );
  const fc =
    cols === 1
      ? 0
      : clamp(
          ((p.lng - bbox.west) / (bbox.east - bbox.west)) * (cols - 1),
          0,
          cols - 1,
        );

  const r0 = Math.floor(fr);
  const c0 = Math.floor(fc);
  const r1 = Math.min(rows - 1, r0 + 1);
  const c1 = Math.min(cols - 1, c0 + 1);
  const dr = fr - r0;
  const dc = fc - c0;

  const at = (r: number, c: number): number | null => elevations[r * cols + c] ?? null;
  const corners: Array<{ v: number | null; w: number }> = [
    { v: at(r0, c0), w: (1 - dr) * (1 - dc) },
    { v: at(r0, c1), w: (1 - dr) * dc },
    { v: at(r1, c0), w: dr * (1 - dc) },
    { v: at(r1, c1), w: dr * dc },
  ];

  let sum = 0;
  let weight = 0;
  for (const { v, w } of corners) {
    if (v === null || w === 0) continue;
    sum += v * w;
    weight += w;
  }
  if (weight > 0) return sum / weight;

  // All weighted corners unknown — take any known corner.
  for (const { v } of corners) if (v !== null) return v;
  return null;
}

/**
 * Build an approximate `ElevationProfile` for a path from a grid.
 *
 * The grid is coarser than the path (cells are ~100 m; a rep's vertices are
 * metres apart), so values are bilinearly interpolated, not independently
 * modelled. We therefore never report better than `sparse` confidence and widen
 * the gradient uncertainty band to match.
 */
export function profileFromGrid(path: Path, grid: ElevationGrid): ElevationProfile {
  const profile = buildElevationProfile(path, sampleElevationGrid(path, grid));
  if (profile.quality === "unknown") return profile;
  return {
    ...profile,
    quality: "sparse",
    gradient: {
      ...profile.gradient,
      uncertaintyPercent: Math.max(profile.gradient.uncertaintyPercent, 3),
    },
  };
}
