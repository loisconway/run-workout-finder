import {
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
  type RouteType,
  type SegmentRequirement,
} from "@/core";
import { seedsNearAnchor } from "./shared";
import { findStraightCandidates, type DistanceProbe } from "./straight";
import { findOutAndBackCandidates } from "./out-and-back";
import { findLoopCandidates } from "./loop";

/**
 * Candidate search — enumerate places that could host the reps as `straight`,
 * `out_and_back`, and `loop` candidates.
 *
 * Generation is deliberately *permissive*: it does not restrict to a narrow
 * band around the interval distance. It returns "approximately target",
 * "shorter repeatable" (½, ⅓ target) and "slightly longer" candidates and
 * lets the recommendation engine decide which are useful. Every candidate
 * carries a `repetitionFit` (how its unit composes into one rep) and a
 * `complexity` analysis.
 *
 * Pure: no I/O, no framework, no AI. Elevation is attached downstream.
 */
export interface FindCandidatesInput {
  graph: RoutableGraph;
  requirement: SegmentRequirement;
  /** Centre of the search (the runner's chosen start point). */
  anchor: LatLng;
  /** How far from the anchor to look, metres. Defaults from the target length. */
  searchRadiusMeters?: number;
  /** Seed nodes to grow candidates from. Defaults to every node in radius. */
  seedNodeIds?: string[];
  /** Max candidates returned across all types. Default 40. */
  limit?: number;
}

// Kept per type before the overall shortlist is cut to `limit`. Generous — the
// recommendation engine, not this stage, decides what is actually good.
const PER_TYPE_KEEP: Record<RouteType, number> = {
  straight: 16,
  out_and_back: 14,
  loop: 14,
  repeated_circuit: 0,
};

/**
 * The lengths candidate generation looks for, derived from the interval target.
 * A generous spread so the recommendation engine can compare rep structures.
 */
export function distanceProbes(targetMeters: number): DistanceProbe[] {
  return (
    [
      // Wide band around the target catches "approximately target" and
      // "slightly longer" in one pass.
      { targetMeters: targetMeters, toleranceMeters: targetMeters * 0.16 },
      { targetMeters: targetMeters / 2, toleranceMeters: targetMeters * 0.1 },
      { targetMeters: targetMeters / 3, toleranceMeters: targetMeters * 0.08 },
    ] as DistanceProbe[]
  ).filter((p) => p.targetMeters >= 220);
}

export function findCandidates(input: FindCandidatesInput): RouteCandidate[] {
  return findCandidatesDetailed(input).candidates;
}

export interface CandidateSearchDiagnostics {
  seedCount: number;
  raw: Record<"straight" | "out_and_back" | "loop", number>;
  keptByType: Record<"straight" | "out_and_back" | "loop", number>;
}

export function findCandidatesDetailed(input: FindCandidatesInput): {
  candidates: RouteCandidate[];
  diagnostics: CandidateSearchDiagnostics;
} {
  const { graph, requirement, anchor } = input;
  const target = requirement.targetLengthMeters;
  const limit = input.limit ?? 40;

  const radius = input.searchRadiusMeters ?? Math.round(target * 1.8 + 500);
  const seedNodeIds = input.seedNodeIds ?? seedsNearAnchor(graph, anchor, radius);

  const probes = distanceProbes(target);
  const common = {
    probes,
    targetPerRepMeters: target,
    repetitionsHint: requirement.repetitions,
  };

  // Seeds are nearest-first; walking/DFS cost scales with seed count, so cap
  // each sub-search to a sensible neighbourhood.
  const straight = findStraightCandidates(
    graph,
    seedNodeIds.slice(0, 3600),
    anchor,
    common,
  );
  const outAndBack = findOutAndBackCandidates(
    graph,
    seedNodeIds.slice(0, 2400),
    anchor,
    common,
  );
  const loops = findLoopCandidates(graph, seedNodeIds, anchor, {
    minMeters: Math.max(220, target * 0.28),
    maxMeters: target * 1.3,
    targetPerRepMeters: target,
    repetitionsHint: requirement.repetitions,
  });

  const perType = [
    ...straight.slice(0, PER_TYPE_KEEP.straight),
    ...outAndBack.slice(0, PER_TYPE_KEEP.out_and_back),
    ...loops.slice(0, PER_TYPE_KEEP.loop),
  ];

  // Reserve a slice of the shortlist for *shorter repeatable* options (2–3
  // clean laps) so the recommendation engine always has them to compare,
  // even when 1-lap candidates dominate the per-type ranking.
  const reserved = Math.min(6, Math.floor(limit * 0.15));
  const primary = orderForShortlist(perType, requirement).slice(0, limit - reserved);
  const multiLap = orderForShortlist(
    [...straight, ...outAndBack, ...loops].filter(
      (c) =>
        c.repetitionFit.nearestWholeLaps >= 2 &&
        c.repetitionFit.cleanRepetition &&
        !primary.includes(c),
    ),
    requirement,
  ).slice(0, reserved);

  const candidates = orderForShortlist([...primary, ...multiLap], requirement);

  return {
    candidates,
    diagnostics: {
      seedCount: seedNodeIds.length,
      raw: {
        straight: straight.length,
        out_and_back: outAndBack.length,
        loop: loops.length,
      },
      keptByType: {
        straight: candidates.filter((c) => c.type === "straight").length,
        out_and_back: candidates.filter((c) => c.type === "out_and_back").length,
        loop: candidates.filter((c) => c.type === "loop").length,
      },
    },
  };
}

/**
 * Order the shortlist so the most *plausible* candidates survive the `limit`
 * cut. This is NOT the recommendation score — no green-space or flatness
 * weighting here on purpose. It prefers candidates that compose cleanly into a
 * rep, are geometrically simple, match the requirement's type preference, and
 * are near the anchor.
 */
function orderForShortlist(
  candidates: RouteCandidate[],
  requirement: SegmentRequirement,
): RouteCandidate[] {
  const typeRank = new Map<RouteType, number>(
    requirement.acceptableTypes.map((t, i) => [t, i]),
  );
  const fitPenalty: Record<RouteCandidate["repetitionFit"]["quality"], number> = {
    exact: 0,
    "clean-multi-lap": 0.6,
    "slight-partial": 1.2,
    "awkward-partial": 2.2,
    "too-long": 3,
  };
  const key = (c: RouteCandidate): number =>
    fitPenalty[c.repetitionFit.quality] +
    // Fewer laps per rep is simpler to execute — a 1-lap 800 beats a 3-lap 260.
    Math.max(0, c.repetitionFit.nearestWholeLaps - 1) * 0.5 +
    c.complexity.score * 2 +
    c.roadCrossingCount * 1 +
    (typeRank.get(c.type) ?? 9) * 0.3 +
    Math.min(1.5, c.distanceFromAnchorMeters / 1500);

  return [...candidates].sort((a, b) => key(a) - key(b));
}
