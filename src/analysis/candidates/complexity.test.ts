import { describe, expect, it } from "vitest";
import { pt } from "@test/fixtures/synthetic";
import { computeComplexity, type ComplexityInput } from "./complexity";

const base: Omit<ComplexityInput, "path"> = {
  type: "straight",
  distanceMeters: 800,
  turnCount: 0,
  junctionCount: 0,
  roadCrossingCount: 0,
  featureOffsetsMeters: [],
  regularity: 1,
};

describe("computeComplexity", () => {
  it("a dead-straight route scores ~0", () => {
    const c = computeComplexity({ ...base, path: [pt(0, 0), pt(400, 0), pt(800, 0)] });
    expect(c.score).toBe(0);
    expect(c.sharpTurns).toBe(0);
    expect(c.irregularity).toBe(0);
    expect(c.meanTurnSeverityDeg).toBe(0);
  });

  it("measures mean turn severity from the geometry", () => {
    // ~120° hairpin
    const c = computeComplexity({
      ...base,
      path: [pt(0, 0), pt(200, 0), pt(100, 170)],
      turnCount: 1,
      regularity: 0.7,
    });
    expect(c.sharpTurns).toBeGreaterThanOrEqual(1);
    expect(c.meanTurnSeverityDeg).toBeGreaterThan(90);
  });

  it("penalises features that are bunched together", () => {
    const spread = computeComplexity({
      ...base,
      path: [pt(0, 0), pt(800, 0)],
      junctionCount: 3,
      featureOffsetsMeters: [200, 400, 600],
    });
    const bunched = computeComplexity({
      ...base,
      path: [pt(0, 0), pt(800, 0)],
      junctionCount: 3,
      featureOffsetsMeters: [40, 80, 120],
    });
    expect(bunched.tightestFeatureSpacingMeters).toBeLessThan(
      spread.tightestFeatureSpacingMeters,
    );
    expect(bunched.score).toBeGreaterThan(spread.score);
  });

  it("a convoluted loop scores higher than a simple one", () => {
    const square = [pt(0, 0), pt(200, 0), pt(200, 200), pt(0, 200)];
    const simple = computeComplexity({
      ...base,
      path: square,
      type: "loop",
      turnCount: 3,
      junctionCount: 2,
      regularity: 0.78,
      featureOffsetsMeters: [200, 400, 600],
    });
    const messy = computeComplexity({
      ...base,
      path: square,
      type: "loop",
      turnCount: 9,
      junctionCount: 14,
      roadCrossingCount: 1,
      regularity: 0.3,
      featureOffsetsMeters: [50, 90, 130, 400],
    });
    expect(messy.score).toBeGreaterThan(simple.score);
  });
});
