import { describe, expect, it } from "vitest";
import type { Path } from "@/core";
import { countTurns, endBearing, startBearing, straightness } from "./path";

const straightLine: Path = [
  { lat: 0, lng: 0 },
  { lat: 0, lng: 0.01 },
  { lat: 0, lng: 0.02 },
];

const rightAngle: Path = [
  { lat: 0, lng: 0 },
  { lat: 0, lng: 0.01 },
  { lat: 0.01, lng: 0.01 },
];

describe("path geometry", () => {
  it("startBearing / endBearing on a straight eastward line ≈ 90°", () => {
    expect(startBearing(straightLine)).toBeCloseTo(90, 0);
    expect(endBearing(straightLine)).toBeCloseTo(90, 0);
  });

  it("countTurns ignores a straight line and catches a 90° corner", () => {
    expect(countTurns(straightLine)).toBe(0);
    expect(countTurns(rightAngle)).toBe(1);
  });

  it("straightness is ~1 for a line and <1 for a corner", () => {
    expect(straightness(straightLine)).toBeCloseTo(1, 2);
    expect(straightness(rightAngle)).toBeLessThan(0.95);
  });
});
