import {
  type Path,
  bearingDegrees,
  bearingDeltaDegrees,
  haversineMeters,
} from "@/core";

/** Bearing over the first segment of a path, degrees from north. */
export function startBearing(path: Path): number {
  if (path.length < 2) return 0;
  return bearingDegrees(path[0]!, path[1]!);
}

/** Bearing over the last segment of a path, degrees from north. */
export function endBearing(path: Path): number {
  if (path.length < 2) return 0;
  return bearingDegrees(path[path.length - 2]!, path[path.length - 1]!);
}

/**
 * Count vertices where the path direction changes by more than `thresholdDeg`.
 * A proxy for "how twisty" — relevant to interval suitability.
 */
export function countTurns(path: Path, thresholdDeg = 45): number {
  let turns = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const inBearing = bearingDegrees(path[i - 1]!, path[i]!);
    const outBearing = bearingDegrees(path[i]!, path[i + 1]!);
    if (bearingDeltaDegrees(inBearing, outBearing) > thresholdDeg) turns++;
  }
  return turns;
}

/**
 * "Straightness": end-to-end distance divided by path length, 0–1.
 * 1.0 is a perfectly straight line; a loop tends toward 0.
 */
export function straightness(path: Path): number {
  if (path.length < 2) return 1;
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += haversineMeters(path[i - 1]!, path[i]!);
  }
  if (length === 0) return 1;
  return haversineMeters(path[0]!, path[path.length - 1]!) / length;
}
