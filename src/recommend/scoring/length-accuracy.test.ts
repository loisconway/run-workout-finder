import { describe, expect, it } from "vitest";
import type { RouteCandidate, SegmentRequirement } from "@/core";
import { lengthAccuracyScorer } from "./length-accuracy";
import { combineScores } from "./combine";

const requirement: SegmentRequirement = {
  targetLengthMeters: 800,
  toleranceMeters: 60,
  repetitions: 5,
  acceptableTypes: ["straight", "out_and_back", "loop", "repeated_circuit"],
  maxAvgGradePercent: 2,
  minSurface: "loose",
  maxTraffic: "low",
  prioritiseRepeatability: true,
};

function candidate(distanceMeters: number): RouteCandidate {
  return {
    id: "c",
    type: "straight",
    path: [],
    distanceMeters,
    startPoint: { lat: 0, lng: 0 },
    endPoint: { lat: 0, lng: 0 },
    edgeIds: [],
    sourceEdgeIds: [],
    repeatsSupported: 6,
    osm: { surfaces: [], traffic: [], runnability: [], wayNames: [] },
    turnCount: 0,
    crossingCount: 0,
    junctionCount: 0,
    roadCrossingCount: 0,
    sideJunctionCount: 0,
    trafficFree: true,
    distanceFromAnchorMeters: 0,
  };
}

describe("lengthAccuracyScorer", () => {
  it("scores 1.0 within tolerance", () => {
    expect(lengthAccuracyScorer(candidate(820), requirement)[0]!.score).toBe(1);
  });

  it("decays outside tolerance", () => {
    const near = lengthAccuracyScorer(candidate(900), requirement)[0]!.score;
    const far = lengthAccuracyScorer(candidate(1100), requirement)[0]!.score;
    expect(near).toBeGreaterThan(far);
    expect(far).toBe(0);
  });

  it("feeds combineScores to a 0–100 overall", () => {
    const breakdown = combineScores(lengthAccuracyScorer(candidate(800), requirement));
    expect(breakdown.overall).toBe(100);
  });
});
