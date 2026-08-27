import type { ScoreBreakdown, ScoreComponent } from "@/core";
import { clamp } from "@/core";

/**
 * Combine sub-scores from several scorers into one 0–100 `ScoreBreakdown`.
 * Weighted mean of component scores; components with weight 0 are kept for
 * display but don't affect the total.
 */
export function combineScores(components: ScoreComponent[]): ScoreBreakdown {
  const totalWeight = components.reduce((sum, c) => sum + c.weight, 0);
  const overall =
    totalWeight === 0
      ? 0
      : components.reduce((sum, c) => sum + clamp(c.score, 0, 1) * c.weight, 0) /
        totalWeight;

  return {
    overall: Math.round(overall * 100),
    components,
  };
}
