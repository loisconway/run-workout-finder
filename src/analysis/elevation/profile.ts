import {
  type ElevationProfile,
  type Path,
  gradeBand,
  haversineMeters,
} from "@/core";

export interface BuildProfileOptions {
  /** Ignore climbs/descents smaller than this between samples, metres. */
  noiseFloorMeters?: number;
  /** Moving-average window (samples) applied before measuring. */
  smoothingWindow?: number;
}

/**
 * Build an approximate `ElevationProfile` from a path and per-vertex elevation
 * samples (as returned by an `ElevationProvider`, `null` where unknown).
 *
 * Everything here is deliberately coarse. Terrain models are ~30 m grid; we
 * smooth hard, apply a noise floor, and report gradient as a band + range
 * rather than a single number.
 */
export function buildElevationProfile(
  path: Path,
  elevations: Array<number | null>,
  options: BuildProfileOptions = {},
): ElevationProfile {
  const noiseFloor = options.noiseFloorMeters ?? 1;
  const window = options.smoothingWindow ?? 3;

  const distancesMeters: number[] = [0];
  for (let i = 1; i < path.length; i++) {
    distancesMeters.push(
      distancesMeters[i - 1]! + haversineMeters(path[i - 1]!, path[i]!),
    );
  }
  const totalDistance = distancesMeters[distancesMeters.length - 1] ?? 0;

  const knownCount = elevations.filter((e) => e !== null).length;
  const quality: ElevationProfile["quality"] =
    knownCount === 0
      ? "unknown"
      : knownCount / elevations.length < 0.7
        ? "sparse"
        : "modelled";

  const filled = interpolateNulls(elevations);
  const smoothed = movingAverage(filled, window);

  let gain = 0;
  let loss = 0;
  let absChange = 0;
  for (let i = 1; i < smoothed.length; i++) {
    const delta = smoothed[i]! - smoothed[i - 1]!;
    if (Math.abs(delta) < noiseFloor) continue;
    if (delta > 0) gain += delta;
    else loss += -delta;
    absChange += Math.abs(delta);
  }

  const avgAbsPercent =
    totalDistance > 0 ? (absChange / totalDistance) * 100 : 0;

  // Uncertainty grows as data gets sparser and as segments get shorter
  // (fewer grid cells sampled).
  const baseUncertainty = quality === "modelled" ? 1 : quality === "sparse" ? 2.5 : 5;
  const shortnessPenalty = totalDistance < 400 ? 1 : 0;

  return {
    distancesMeters,
    elevationsMeters: smoothed.map((v) => Math.round(v * 10) / 10),
    gainMeters: Math.round(gain),
    lossMeters: Math.round(loss),
    gradient: {
      band: gradeBand(avgAbsPercent),
      avgAbsPercent: Math.round(avgAbsPercent * 10) / 10,
      uncertaintyPercent: baseUncertainty + shortnessPenalty,
    },
    quality,
  };
}

function interpolateNulls(values: Array<number | null>): number[] {
  const out = values.map((v) => (v === null ? Number.NaN : v));
  const firstKnown = out.findIndex((v) => !Number.isNaN(v));
  if (firstKnown === -1) return out.map(() => 0);

  for (let i = 0; i < out.length; i++) {
    if (!Number.isNaN(out[i]!)) continue;
    const prev = lastKnownBefore(out, i);
    const next = firstKnownAfter(out, i);
    if (prev === -1) out[i] = out[next]!;
    else if (next === -1) out[i] = out[prev]!;
    else {
      const t = (i - prev) / (next - prev);
      out[i] = out[prev]! + t * (out[next]! - out[prev]!);
    }
  }
  return out;
}

function lastKnownBefore(arr: number[], index: number): number {
  for (let i = index - 1; i >= 0; i--) if (!Number.isNaN(arr[i]!)) return i;
  return -1;
}
function firstKnownAfter(arr: number[], index: number): number {
  for (let i = index + 1; i < arr.length; i++) if (!Number.isNaN(arr[i]!)) return i;
  return -1;
}

function movingAverage(values: number[], window: number): number[] {
  if (window <= 1 || values.length === 0) return [...values];
  const half = Math.floor(window / 2);
  return values.map((_, i) => {
    const lo = Math.max(0, i - half);
    const hi = Math.min(values.length - 1, i + half);
    let sum = 0;
    for (let j = lo; j <= hi; j++) sum += values[j]!;
    return sum / (hi - lo + 1);
  });
}
