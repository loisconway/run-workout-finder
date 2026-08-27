import type {
  RouteCandidate,
  RouteRecommendation,
  SpatialRequirements,
} from "@/core";
import { scoreCandidate } from "./scoring/score-candidate";
import { resolveProfile } from "./scoring/profiles";
import { explainScore, warningsFor } from "./explain";

/**
 * The recommendation engine: score every candidate against the spatial
 * requirements with a named profile, and return them ranked by total.
 *
 * Pure. Candidates should already carry an `elevation` profile (attached by an
 * upstream enrichment step); a candidate without one is scored with a neutral
 * flatness sub-score and reduced confidence.
 *
 * Candidate *generation* is separate and upstream — this never resurrects
 * filtered ground or invents candidates.
 */
export interface RecommendOptions {
  /** Scoring profile name. Defaults to `intervals`. */
  profile?: string;
  /** Trim to the top N. */
  limit?: number;
}

export function recommend(
  candidates: RouteCandidate[],
  spatial: SpatialRequirements,
  options: RecommendOptions = {},
): RouteRecommendation[] {
  if (!spatial.primarySegment) return [];
  const profile = resolveProfile(options.profile);

  const ranked = candidates
    .map((candidate): RouteRecommendation => {
      const score = scoreCandidate(candidate, spatial, profile);
      return {
        candidate,
        score,
        reasons: explainScore(score),
        warnings: warningsFor(candidate, spatial),
      };
    })
    .sort(
      (a, b) =>
        b.score.total - a.score.total ||
        // Stable tie-break: prefer nearer, then a stable id order.
        a.candidate.distanceFromAnchorMeters - b.candidate.distanceFromAnchorMeters ||
        (a.candidate.id < b.candidate.id ? -1 : 1),
    );

  return options.limit ? ranked.slice(0, options.limit) : ranked;
}
