import type { Explanation, ScoreBreakdown } from "@/core";

/**
 * Turn a `ScoreBreakdown` into human-readable reasons. Rule-based and pure.
 * A later optional AI pass may rewrite `text` for tone; `code` stays stable so
 * tests and analytics don't move.
 *
 * Phase 0 ships a minimal version: it surfaces the strongest component as a
 * positive and the weakest as a caveat. It grows alongside the real scorers.
 */
export function explain(score: ScoreBreakdown): Explanation[] {
  const scored = score.components.filter((c) => c.weight > 0);
  if (scored.length === 0) return [];

  const sorted = [...scored].sort((a, b) => b.score - a.score);
  const best = sorted[0]!;
  const worst = sorted[sorted.length - 1]!;

  const reasons: Explanation[] = [
    { code: `${best.key}_ok`, kind: "positive", text: best.detail },
  ];
  if (worst !== best && worst.score < 0.6) {
    reasons.push({ code: `${worst.key}_weak`, kind: "caveat", text: worst.detail });
  }
  return reasons;
}
