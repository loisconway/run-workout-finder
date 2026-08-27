import { type Path, type RouteComplexity, type RouteType, clamp } from "@/core";
import { countTurns } from "@/analysis/geometry/path";

/**
 * Geometric "how complicated is this route" analysis: raw components plus a
 * provisional 0–1 composite. The composite's blend is deliberately NOT a tuned
 * scoring weight — it is a rough summary so the diagnostic can sort by it. The
 * recommendation engine will consume the raw components with its own weights.
 */
export interface ComplexityInput {
  path: Path;
  type: RouteType;
  distanceMeters: number;
  /** >45° turn count along one rep (already computed by the candidate builder). */
  turnCount: number;
  junctionCount: number;
  roadCrossingCount: number;
  /**
   * Route regularity, 0–1, 1 = ideal shape: straightness for open routes,
   * Polsby–Popper compactness for loops. Supplied by the caller to avoid a
   * geometry re-walk.
   */
  regularity: number;
}

// Provisional normalisation caps — the point at which a component is treated as
// "as bad as it gets". Not tuned.
const TURNS_PER_100M_CAP = 4;
const SHARP_TURNS_CAP = 4;
const JUNCTIONS_CAP = 10;
const ROAD_CROSSINGS_CAP = 3;

export function computeComplexity(input: ComplexityInput): RouteComplexity {
  const sharpTurns = countTurns(input.path, 90);
  const turnsPer100m =
    input.distanceMeters > 0 ? (input.turnCount / input.distanceMeters) * 100 : 0;
  const irregularity = clamp(1 - input.regularity, 0, 1);

  // Provisional composite — blend is NOT tuned.
  const score = clamp(
    0.3 * clamp(turnsPer100m / TURNS_PER_100M_CAP, 0, 1) +
      0.2 * clamp(sharpTurns / SHARP_TURNS_CAP, 0, 1) +
      0.2 * clamp(input.junctionCount / JUNCTIONS_CAP, 0, 1) +
      0.15 * clamp(input.roadCrossingCount / ROAD_CROSSINGS_CAP, 0, 1) +
      0.15 * irregularity,
    0,
    1,
  );

  return {
    turns: input.turnCount,
    sharpTurns,
    junctions: input.junctionCount,
    roadCrossings: input.roadCrossingCount,
    turnsPer100m: Math.round(turnsPer100m * 10) / 10,
    irregularity: Math.round(irregularity * 100) / 100,
    score: Math.round(score * 100) / 100,
  };
}
