import type { RepetitionFit, RouteType } from "@/core";

/**
 * Work out how a candidate's repeatable unit composes into one interval rep.
 *
 * The "unit" is what the runner repeats:
 *  - loop         → the circuit distance (run whole laps)
 *  - out_and_back → the there-and-back distance (run whole there-and-backs)
 *  - straight     → the length (run it, jog back, repeat) — but if it's already
 *                   at least the target, you just run the target distance on it
 *
 * This is descriptive. Whether an awkward lap count actually disqualifies a
 * venue is the recommendation engine's call, with configurable weights.
 */
const WHOLE_TOL = 0.06; // within 6% of a whole number counts as "clean"
const SLIGHT_TOL = 0.15;

export function computeRepetitionFit(
  type: RouteType,
  unitMeters: number,
  targetPerRepMeters: number,
): RepetitionFit {
  const lapsRaw = unitMeters > 0 ? targetPerRepMeters / unitMeters : 0;
  const nearestWholeLaps = Math.max(1, Math.round(lapsRaw));
  const wholeLapDistanceMeters = nearestWholeLaps * unitMeters;
  const partialLapMeters = targetPerRepMeters - wholeLapDistanceMeters;
  const lapRemainder = Math.abs(lapsRaw - Math.round(lapsRaw));
  const isOpen = type !== "loop";

  let quality: RepetitionFit["quality"];
  if (isOpen && lapsRaw <= 1 + WHOLE_TOL) {
    // Route is at least the target length: run the target distance along it.
    quality = "exact";
  } else if (Math.abs(lapsRaw - 1) <= WHOLE_TOL) {
    quality = "exact";
  } else if (!isOpen && lapsRaw < 1 - WHOLE_TOL) {
    // A loop longer than the target — you'd have to stop part-way round.
    quality = "too-long";
  } else if (lapRemainder <= WHOLE_TOL) {
    quality = "clean-multi-lap";
  } else if (lapRemainder <= SLIGHT_TOL) {
    quality = "slight-partial";
  } else {
    quality = "awkward-partial";
  }

  return {
    targetPerRepMeters,
    unitMeters: Math.round(unitMeters),
    lapsPerRep: Math.round(lapsRaw * 100) / 100,
    nearestWholeLaps,
    wholeLapDistanceMeters: Math.round(wholeLapDistanceMeters),
    partialLapMeters: Math.round(partialLapMeters),
    lapRemainder: Math.round(lapRemainder * 100) / 100,
    cleanRepetition: quality === "exact" || quality === "clean-multi-lap",
    quality,
  };
}
