import {
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
} from "@/core";
import { straightness } from "@/analysis/geometry/path";
import {
  buildCandidate,
  dedupeCandidates,
  stitchGeometry,
} from "./shared";
import { walkDirectional } from "./walk";

/** One length to probe for, with its acceptance tolerance. */
export interface DistanceProbe {
  targetMeters: number;
  toleranceMeters: number;
}

export interface StraightSearchOptions {
  /** Lengths to look for (e.g. ~target, ~half-target for 2 lengths per rep). */
  probes: DistanceProbe[];
  /** Interval distance one rep should cover — passed to `repetitionFit`. */
  targetPerRepMeters: number;
  /** Heading change tolerated at a junction while still "going straight". */
  maxJunctionTurnDeg?: number;
  /** Minimum end-to-end / along-path ratio to accept as "straight". */
  minStraightness?: number;
  /** Reject if more than this many >45° turns along the segment. */
  maxSharpTurns?: number;
  /** Reject if the runner would cross a road more than this many times per rep. */
  maxRoadCrossings?: number;
  maxEdgesPerWalk?: number;
  /** Reps requested for the step — recorded as `repeatsSupported`. */
  repetitionsHint?: number;
}

/**
 * `straight` candidates: continuous, near-straight runnable stretches, to be
 * run as reps with a jog-back recovery. Probes several lengths so the
 * recommendation engine can compare "one rep = one length" against "one rep =
 * two lengths".
 */
export function findStraightCandidates(
  graph: RoutableGraph,
  seedNodeIds: string[],
  anchor: LatLng,
  options: StraightSearchOptions,
): RouteCandidate[] {
  const maxJunctionTurnDeg = options.maxJunctionTurnDeg ?? 30;
  const minStraightness = options.minStraightness ?? 0.72;
  const maxSharpTurns = options.maxSharpTurns ?? 2;
  const maxRoadCrossings = options.maxRoadCrossings ?? 2;
  const maxEdges = options.maxEdgesPerWalk ?? 30;

  const found: RouteCandidate[] = [];
  const seenWalks = new Set<string>();

  for (const seedId of seedNodeIds) {
    const seed = graph.nodes.get(seedId);
    if (!seed) continue;

    for (const startEdgeId of seed.outEdgeIds) {
      for (const probe of options.probes) {
        const walk = walkDirectional(graph, startEdgeId, {
          targetMeters: probe.targetMeters,
          toleranceMeters: probe.toleranceMeters,
          maxJunctionTurnDeg,
          requireReversible: false,
          maxEdges,
        });
        if (!walk) continue;

        // Canonicalise direction so A→B and B→A aren't scored twice.
        const key = [...walk.edgeIds].sort().join("|");
        if (seenWalks.has(key)) continue;
        seenWalks.add(key);

        const geom = stitchGeometry(graph, walk.edgeIds);
        if (straightness(geom) < minStraightness) continue;

        const candidate = buildCandidate({
          id: `straight:${walk.edgeIds[0]}:${walk.edgeIds.length}`,
          type: "straight",
          graph,
          edgeIds: walk.edgeIds,
          anchor,
          targetPerRepMeters: options.targetPerRepMeters,
          repeatsSupported: Math.max(1, options.repetitionsHint ?? 1),
        });
        if (candidate.turnCount > maxSharpTurns) continue;
        // Reps broken up by repeated road crossings are not worth offering.
        if (candidate.roadCrossingCount > maxRoadCrossings) continue;

        found.push(candidate);
      }
    }
  }

  found.sort((a, b) => straightRank(a) - straightRank(b));
  return dedupeCandidates(found);
}

const FIT_PENALTY: Record<RouteCandidate["repetitionFit"]["quality"], number> = {
  exact: 0,
  "clean-multi-lap": 0.6,
  "slight-partial": 1.4,
  "awkward-partial": 2.5,
  "too-long": 3,
};

/**
 * Ordering for the per-type cap only — NOT a scoring model. Prefers straights
 * that make one clean rep, are simple, and are interruption-free. Keeps a
 * spread of lengths so a ~target straight isn't buried under many short ones.
 */
function straightRank(c: RouteCandidate): number {
  return (
    FIT_PENALTY[c.repetitionFit.quality] +
    Math.max(0, c.repetitionFit.nearestWholeLaps - 1) * 0.5 +
    c.complexity.score * 3 +
    c.roadCrossingCount * 1.5 +
    c.sideJunctionCount * 0.15 +
    (c.trafficFree ? 0 : 0.4) +
    (c.osm.runnability.includes("poor") ? 0.5 : 0) +
    (c.greenSpace ? -0.4 * c.greenSpace.coverage : 0)
  );
}
