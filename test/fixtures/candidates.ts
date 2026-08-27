import type {
  ElevationProfile,
  RouteCandidate,
  SegmentRequirement,
  SpatialRequirements,
} from "@/core";
import { gradeBand } from "@/core";
import type { StraightSearchOptions } from "@/analysis/candidates/straight";
import type { OutAndBackSearchOptions } from "@/analysis/candidates/out-and-back";
import type { LoopSearchOptions } from "@/analysis/candidates/loop";

/**
 * Test-only helpers: build the (verbose) candidate-search option objects and
 * whole `RouteCandidate`s without repeating every field.
 */

export function straightOpts(
  target: number,
  tol: number,
  extra: Partial<StraightSearchOptions> = {},
): StraightSearchOptions {
  return {
    probes: [{ targetMeters: target, toleranceMeters: tol }],
    targetPerRepMeters: target,
    ...extra,
  };
}

export function outAndBackOpts(
  target: number,
  tol: number,
  extra: Partial<OutAndBackSearchOptions> = {},
): OutAndBackSearchOptions {
  return {
    probes: [{ targetMeters: target, toleranceMeters: tol }],
    targetPerRepMeters: target,
    ...extra,
  };
}

export function loopOpts(
  target: number,
  tol: number,
  extra: Partial<LoopSearchOptions> = {},
): LoopSearchOptions {
  return {
    minMeters: target - tol,
    maxMeters: target + tol,
    targetPerRepMeters: target,
    ...extra,
  };
}

export function makeCandidate(over: Partial<RouteCandidate> = {}): RouteCandidate {
  return {
    id: "c",
    type: "straight",
    path: [],
    distanceMeters: 800,
    startPoint: { lat: 0, lng: 0 },
    endPoint: { lat: 0, lng: 0 },
    edgeIds: [],
    sourceEdgeIds: [],
    repeatsSupported: 5,
    osm: { surfaces: [], traffic: [], runnability: [], wayNames: [] },
    execution: {
      targetPerRepMeters: 800,
      unitMeters: 800,
      unitsPerRep: 1,
      strategies: [
        {
          kind: "direct",
          unitRepeats: 1,
          coveredMeters: 800,
          deviationMeters: 0,
          partialMeters: 0,
          quality: "exact",
          summary: "run the 800 m route once",
        },
      ],
      best: {
        kind: "direct",
        unitRepeats: 1,
        coveredMeters: 800,
        deviationMeters: 0,
        partialMeters: 0,
        quality: "exact",
        summary: "run the 800 m route once",
      },
    },
    complexity: {
      turns: 0,
      sharpTurns: 0,
      junctions: 0,
      roadCrossings: 0,
      turnsPer100m: 0,
      meanTurnSeverityDeg: 0,
      tightestFeatureSpacingMeters: 800,
      irregularity: 0,
      score: 0,
    },
    interruption: {
      interruptionCount: 0,
      longestUninterruptedMeters: 800,
      meanUninterruptedMeters: 800,
      longestUninterruptedFraction: 1,
    },
    recoveryHeadroomMeters: 0,
    turnCount: 0,
    crossingCount: 0,
    junctionCount: 0,
    roadCrossingCount: 0,
    sideJunctionCount: 0,
    trafficFree: true,
    distanceFromAnchorMeters: 0,
    ...over,
  };
}

export function makeElevation(
  avgAbsPercent: number,
  uncertaintyPercent = 3,
  quality: ElevationProfile["quality"] = "sparse",
): ElevationProfile {
  return {
    distancesMeters: [0, 400, 800],
    elevationsMeters: [10, 10, 10],
    gainMeters: 0,
    lossMeters: 0,
    gradient: { band: gradeBand(avgAbsPercent), avgAbsPercent, uncertaintyPercent },
    quality,
  };
}

export function makeSegmentRequirement(
  over: Partial<SegmentRequirement> = {},
): SegmentRequirement {
  return {
    targetLengthMeters: 800,
    lengthIsEstimate: false,
    toleranceMeters: 64,
    repetitions: 5,
    acceptableTypes: ["straight", "out_and_back", "loop", "repeated_circuit"],
    maxAvgGradePercent: 2,
    minSurface: "loose",
    maxTraffic: "low",
    prioritiseRepeatability: true,
    ...over,
  };
}

export function makeSpatial(over: Partial<SpatialRequirements> = {}): SpatialRequirements {
  const { primarySegment, ...rest } = over;
  return {
    anchor: { lat: 51.5, lng: -0.1 },
    searchRadiusMeters: 1600,
    cohesiveVenue: true,
    warmupMeters: 0,
    cooldownMeters: 0,
    ...rest,
    primarySegment: makeSegmentRequirement(primarySegment),
  };
}
