import { describe, expect, it } from "vitest";
import { pt } from "@test/fixtures/synthetic";
import { computeComplexity } from "./complexity";

describe("computeComplexity", () => {
  it("a dead-straight route scores ~0", () => {
    const c = computeComplexity({
      path: [pt(0, 0), pt(400, 0), pt(800, 0)],
      type: "straight",
      distanceMeters: 800,
      turnCount: 0,
      junctionCount: 0,
      roadCrossingCount: 0,
      regularity: 1,
    });
    expect(c.score).toBe(0);
    expect(c.sharpTurns).toBe(0);
    expect(c.irregularity).toBe(0);
  });

  it("counts sharp turns (>90°) separately from turns", () => {
    // zig-zag with ~135° reversals
    const c = computeComplexity({
      path: [pt(0, 0), pt(100, 0), pt(0, 40), pt(100, 80), pt(0, 120)],
      type: "straight",
      distanceMeters: 500,
      turnCount: 3,
      junctionCount: 0,
      roadCrossingCount: 0,
      regularity: 0.2,
    });
    expect(c.sharpTurns).toBeGreaterThanOrEqual(2);
    expect(c.score).toBeGreaterThan(0.3);
  });

  it("a convoluted loop scores higher than a simple one", () => {
    const simple = computeComplexity({
      path: [pt(0, 0), pt(200, 0), pt(200, 200), pt(0, 200)],
      type: "loop",
      distanceMeters: 800,
      turnCount: 3,
      junctionCount: 2,
      roadCrossingCount: 0,
      regularity: 0.78,
    });
    const messy = computeComplexity({
      path: [pt(0, 0), pt(200, 0), pt(200, 200), pt(0, 200)],
      type: "loop",
      distanceMeters: 800,
      turnCount: 9,
      junctionCount: 14,
      roadCrossingCount: 1,
      regularity: 0.3,
    });
    expect(messy.score).toBeGreaterThan(simple.score);
  });
});
