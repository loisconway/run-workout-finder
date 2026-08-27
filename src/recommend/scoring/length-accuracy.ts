import type { RouteScorer, ScoreComponent } from "@/core";
import { roundDistanceM } from "@/core";

/**
 * Reference scorer: how close is one repetition to the target length?
 *
 * This is the pattern every other scorer follows — a pure
 * `(candidate, requirement) => ScoreComponent[]`. Full scorer (flatness,
 * traffic, surface, repeatability, anchor distance) arrives with candidate
 * search in a later phase.
 */
export const lengthAccuracyScorer: RouteScorer = (candidate, requirement): ScoreComponent[] => {
  const { targetLengthMeters, toleranceMeters } = requirement;
  const delta = candidate.distanceMeters - targetLengthMeters;
  const absDelta = Math.abs(delta);

  // 1.0 within tolerance, decaying linearly to 0 at 3× tolerance.
  const score =
    absDelta <= toleranceMeters
      ? 1
      : Math.max(0, 1 - (absDelta - toleranceMeters) / (2 * toleranceMeters));

  const direction = delta === 0 ? "exact" : delta > 0 ? "long" : "short";
  const detail =
    direction === "exact" || absDelta <= toleranceMeters
      ? `${roundDistanceM(candidate.distanceMeters)} m vs ${targetLengthMeters} m target — within range`
      : `${roundDistanceM(candidate.distanceMeters)} m vs ${targetLengthMeters} m target — ${roundDistanceM(absDelta)} m ${direction}`;

  return [{ key: "length_accuracy", score, weight: 0.35, detail }];
};
