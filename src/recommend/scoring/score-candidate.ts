import {
  type CandidateScore,
  type DimensionScore,
  type RouteCandidate,
  type ScoringDimensionKey,
  type SpatialRequirements,
  clamp,
} from "@/core";
import { DIMENSION_SCORERS, scoreConfidence, type ScoreContext } from "./dimension-scorers";
import { type ScoringProfile, resolveProfile } from "./profiles";

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;
const r4 = (n: number): number => Math.round(n * 10000) / 10000;

/**
 * Score one candidate against the spatial requirements using a profile.
 * Transparent: every dimension appears in `dimensions` (in profile order) with
 * its sub-score, weight and weighted points, so a result can always be
 * explained. `confidence` is applied as a small shrink, never as a dimension.
 */
export function scoreCandidate(
  candidate: RouteCandidate,
  spatial: SpatialRequirements,
  profileOrName?: ScoringProfile | string,
): CandidateScore {
  const profile =
    typeof profileOrName === "object" ? profileOrName : resolveProfile(profileOrName);
  if (!spatial.primarySegment) {
    throw new Error("scoreCandidate needs spatial.primarySegment");
  }
  const ctx: ScoreContext = {
    candidate,
    spatial,
    requirement: spatial.primarySegment,
    profile,
  };

  const keys = Object.keys(profile.weights) as ScoringDimensionKey[];
  const dimensions: DimensionScore[] = keys.map((key) => {
    const { subScore, detail } = DIMENSION_SCORERS[key](ctx);
    const weight = profile.weights[key];
    const sub = r2(clamp(subScore, 0, 1));
    return {
      key,
      subScore: sub,
      weight,
      weightedPoints: r4(sub * weight),
      detail,
    };
  });

  const totalWeight = dimensions.reduce((s, d) => s + d.weight, 0);
  const quality =
    totalWeight === 0
      ? 0
      : (dimensions.reduce((s, d) => s + d.subScore * d.weight, 0) / totalWeight) * 100;

  const { confidence, detail: confidenceDetail } = scoreConfidence(ctx);
  const total = quality * (1 - profile.lowConfidencePenalty * (1 - confidence));

  return {
    profile: profile.name,
    quality: r1(quality),
    confidence,
    confidenceDetail,
    total: r1(total),
    dimensions,
  };
}
