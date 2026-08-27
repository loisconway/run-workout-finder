import type { CandidateScore, Explanation, RouteCandidate, SpatialRequirements } from "@/core";
import { greenSpaceDesirability } from "@/core";

/**
 * Turn a `CandidateScore` into human-readable reasons. Rule-based and pure.
 * `code` is stable for tests/analytics; `text` is a first draft an optional AI
 * pass may later rewrite for tone.
 *
 * Surfaces the two dimensions contributing the most, and any dimension scoring
 * poorly (< 0.45) as a caveat.
 */
export function explainScore(score: CandidateScore): Explanation[] {
  const weighted = score.dimensions.filter((d) => d.weight > 0);
  if (weighted.length === 0) return [];

  const byContribution = [...weighted].sort((a, b) => b.weightedPoints - a.weightedPoints);
  const reasons: Explanation[] = [];

  for (const d of byContribution.slice(0, 2)) {
    if (d.subScore >= 0.6) {
      reasons.push({ code: `${d.key}_strong`, kind: "positive", text: d.detail });
    }
  }
  for (const d of [...weighted].sort((a, b) => a.subScore - b.subScore)) {
    if (d.subScore < 0.45) {
      reasons.push({ code: `${d.key}_weak`, kind: "caveat", text: d.detail });
      break;
    }
  }
  if (score.confidence < 0.7) {
    reasons.push({
      code: "low_confidence",
      kind: "caveat",
      text: `lower confidence — ${score.confidenceDetail}`,
    });
  }
  return reasons;
}

/**
 * Hard cautions that don't stop a candidate being offered (legally-inaccessible
 * ground is filtered out before scoring). Pure.
 */
export function warningsFor(
  candidate: RouteCandidate,
  spatial: SpatialRequirements,
): string[] {
  const w: string[] = [];
  if (candidate.roadCrossingCount >= 2) {
    w.push(`crosses a road ${candidate.roadCrossingCount}× per rep`);
  }
  if (candidate.osm.traffic.includes("high")) w.push("runs alongside a busy road");
  if (candidate.greenSpace && greenSpaceDesirability(candidate.greenSpace.kind) === "discouraged") {
    w.push(`${candidate.greenSpace.name ?? candidate.greenSpace.kind}: check access & etiquette`);
  }
  const e = candidate.elevation;
  if (e && e.gradient.band === "steep") {
    w.push(`steep — avg |grade| ~${e.gradient.avgAbsPercent}%`);
  }
  const rec = spatial.recovery;
  if (
    rec &&
    rec.needsContinuousSpaceMeters > 0 &&
    candidate.type !== "loop" &&
    candidate.recoveryHeadroomMeters < rec.needsContinuousSpaceMeters * 0.5
  ) {
    w.push("recovery would be tight in this venue");
  }
  return w;
}
