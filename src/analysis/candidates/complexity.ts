import { type Path, type RouteComplexity, type RouteType, clamp } from "@/core";
import { turnPoints } from "@/analysis/geometry/path";

/**
 * Geometric "how complicated is this route" analysis: raw counts, plus
 * spacing / severity measures that carry more information than the counts
 * alone, plus a provisional 0–1 composite. The composite's blend is
 * deliberately NOT a tuned scoring weight.
 */
export interface ComplexityInput {
  path: Path;
  type: RouteType;
  distanceMeters: number;
  /** >45° turn count along one rep (from the candidate builder). */
  turnCount: number;
  junctionCount: number;
  roadCrossingCount: number;
  /**
   * Cumulative offsets (metres) of every "feature" along the rep — turns,
   * junctions and crossings merged and sorted. Used for feature spacing.
   */
  featureOffsetsMeters: number[];
  /** Route regularity 0–1 (straightness for open routes, compactness for loops). */
  regularity: number;
}

// Provisional normalisation caps — "as bad as it gets". Not tuned.
const TURNS_PER_100M_CAP = 4;
const SHARP_TURNS_CAP = 4;
const JUNCTIONS_CAP = 10;
const ROAD_CROSSINGS_CAP = 3;
/** A rep with features closer than this is treated as "bunched". */
const TIGHT_SPACING_CAP = 120;

export function computeComplexity(input: ComplexityInput): RouteComplexity {
  const turns = turnPoints(input.path, 45);
  const sharpTurns = turns.filter((t) => t.deltaDeg > 90).length;
  const turnsPer100m =
    input.distanceMeters > 0 ? (input.turnCount / input.distanceMeters) * 100 : 0;
  const meanTurnSeverityDeg =
    turns.length > 0 ? turns.reduce((s, t) => s + t.deltaDeg, 0) / turns.length : 0;

  const offsets = [...input.featureOffsetsMeters].sort((a, b) => a - b);
  let tightestSpacing = input.distanceMeters;
  for (let i = 1; i < offsets.length; i++) {
    tightestSpacing = Math.min(tightestSpacing, offsets[i]! - offsets[i - 1]!);
  }

  const irregularity = clamp(1 - input.regularity, 0, 1);

  // Provisional composite — blend is NOT tuned.
  const score = clamp(
    0.25 * clamp(turnsPer100m / TURNS_PER_100M_CAP, 0, 1) +
      0.15 * clamp(sharpTurns / SHARP_TURNS_CAP, 0, 1) +
      0.15 * clamp(input.junctionCount / JUNCTIONS_CAP, 0, 1) +
      0.15 * clamp(input.roadCrossingCount / ROAD_CROSSINGS_CAP, 0, 1) +
      0.15 * clamp(1 - tightestSpacing / TIGHT_SPACING_CAP, 0, 1) +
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
    meanTurnSeverityDeg: Math.round(meanTurnSeverityDeg),
    tightestFeatureSpacingMeters: Math.round(tightestSpacing),
    irregularity: Math.round(irregularity * 100) / 100,
    score: Math.round(score * 100) / 100,
  };
}
