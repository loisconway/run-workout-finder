import {
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
  type RouteType,
  type SegmentRequirement,
} from "@/core";
import { seedsNearAnchor } from "./shared";
import { findStraightCandidates } from "./straight";
import { findOutAndBackCandidates } from "./out-and-back";
import { findLoopCandidates } from "./loop";

/**
 * Candidate search — the highest-risk part of the product.
 *
 * Given a routable graph, a search anchor, and a `SegmentRequirement` (target
 * length, tolerance, reps), enumerate places that could host the reps as
 * `straight`, `out_and_back`, and `loop` candidates.
 *
 * This is Phase 1: correct and deterministic, deliberately not optimised.
 * Scoring / ranking / elevation happen downstream — every candidate here has
 * geometry and geometric metadata but no `elevation` yet.
 *
 * Pure: no I/O, no framework, no AI.
 */
export interface FindCandidatesInput {
  graph: RoutableGraph;
  requirement: SegmentRequirement;
  /** Centre of the search (the runner's chosen start point). */
  anchor: LatLng;
  /**
   * How far from the anchor to look for candidate ground, metres. Defaults to
   * roughly 1.5× the target length plus a margin.
   */
  searchRadiusMeters?: number;
  /** Seed nodes to grow candidates from. Defaults to every node in radius. */
  seedNodeIds?: string[];
  /** Max candidates returned across all types. Default 24. */
  limit?: number;
}

const PER_TYPE_KEEP: Record<RouteType, number> = {
  straight: 10,
  out_and_back: 8,
  loop: 8,
  repeated_circuit: 0,
};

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
  const tolerance = requirement.toleranceMeters;
  const limit = input.limit ?? 24;

  const radius = input.searchRadiusMeters ?? Math.round(target * 1.5 + 300);
  const seedNodeIds =
    input.seedNodeIds ?? seedsNearAnchor(graph, anchor, radius);

  const straight = findStraightCandidates(graph, seedNodeIds, anchor, {
    targetMeters: target,
    toleranceMeters: tolerance,
    repetitionsHint: requirement.repetitions,
  });
  const outAndBack = findOutAndBackCandidates(graph, seedNodeIds, anchor, {
    targetMeters: target,
    toleranceMeters: tolerance,
    repetitionsHint: requirement.repetitions,
  });
  const loops = findLoopCandidates(graph, seedNodeIds, anchor, {
    targetMeters: target,
    toleranceMeters: tolerance,
    repetitionsHint: requirement.repetitions,
  });

  const byPreference = orderByRequirement(
    [
      ...straight.slice(0, PER_TYPE_KEEP.straight),
      ...outAndBack.slice(0, PER_TYPE_KEEP.out_and_back),
      ...loops.slice(0, PER_TYPE_KEEP.loop),
    ],
    requirement,
  );

  const candidates = byPreference.slice(0, limit);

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
 * Order candidates by: how well the length matches, then the requirement's
 * type preference, then geometric cleanliness. This is a provisional ordering
 * so the dev tool surfaces the most relevant candidates first — the real
 * multi-signal scorer (flatness, traffic, repeatability) lands with the
 * recommendation engine.
 */
function orderByRequirement(
  candidates: RouteCandidate[],
  requirement: SegmentRequirement,
): RouteCandidate[] {
  const typeRank = new Map<RouteType, number>(
    requirement.acceptableTypes.map((t, i) => [t, i]),
  );
  const provisionalScore = (c: RouteCandidate): number => {
    const lengthErr = Math.abs(c.distanceMeters - requirement.targetLengthMeters);
    const lengthScore = Math.max(0, 1 - lengthErr / (requirement.toleranceMeters * 3));
    const typePenalty = (typeRank.get(c.type) ?? 9) * 0.08;
    const interruption =
      -c.roadCrossingCount * 0.25 -
      c.sideJunctionCount * 0.03 -
      c.crossingCount * 0.05 -
      c.turnCount * 0.01;
    const trafficFreeBonus = c.trafficFree ? 0.15 : 0;
    const greenBonus = c.greenSpace ? c.greenSpace.coverage * 0.25 : 0;
    // Mild pull toward the anchor: a great venue 1.5 km away still shows, but
    // an equally good one next door outranks it.
    const anchorPenalty = Math.min(0.3, c.distanceFromAnchorMeters / 4000);
    return (
      lengthScore - typePenalty + interruption + trafficFreeBonus + greenBonus - anchorPenalty
    );
  };
  return [...candidates].sort((a, b) => provisionalScore(b) - provisionalScore(a));
}
