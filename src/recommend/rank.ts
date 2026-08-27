import type {
  RouteCandidate,
  RouteRecommendation,
  SegmentRequirement,
} from "@/core";
import { combineScores } from "./scoring/combine";
import { lengthAccuracyScorer } from "./scoring/length-accuracy";
import { explain } from "./explain";

/**
 * Rank candidates for a segment requirement.
 *
 * Phase 0 wires the pipeline end to end with the ONE scorer that exists
 * (length accuracy). As real scorers land they are added to `SCORERS` and the
 * type-preference / repeatability weighting is folded in here. Candidates that
 * fail a hard constraint are expected to be filtered *before* this function —
 * ranking never resurrects legally-inaccessible ground.
 */
const SCORERS = [lengthAccuracyScorer];

export function rankCandidates(
  candidates: RouteCandidate[],
  requirement: SegmentRequirement,
): RouteRecommendation[] {
  return candidates
    .map((candidate): RouteRecommendation => {
      const components = SCORERS.flatMap((score) => score(candidate, requirement));
      const score = combineScores(components);
      return {
        candidate,
        score,
        matchedAgainst: "primarySegment",
        reasons: explain(score),
        warnings: [],
      };
    })
    .sort((a, b) => b.score.overall - a.score.overall);
}
