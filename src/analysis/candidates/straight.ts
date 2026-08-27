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

export interface StraightSearchOptions {
  targetMeters: number;
  toleranceMeters: number;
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
 * `straight` candidates: continuous, near-straight runnable stretches of about
 * the target length, to be run as reps with a jog-back recovery. Preference is
 * for few junctions and few sharp turns.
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
      const walk = walkDirectional(graph, startEdgeId, {
        targetMeters: options.targetMeters,
        toleranceMeters: options.toleranceMeters,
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
        // A straight of ~target length hosts the whole rep set (jog-back recovery).
        repeatsSupported: Math.max(1, options.repetitionsHint ?? 1),
      });
      if (candidate.turnCount > maxSharpTurns) continue;
      // Reps broken up by repeated road crossings are not worth offering.
      if (candidate.roadCrossingCount > maxRoadCrossings) continue;

      found.push(candidate);
    }
  }

  found.sort((a, b) => straightRank(b) - straightRank(a));
  return dedupeCandidates(found);
}

/** Local quality heuristic used only to order results before dedupe. */
function straightRank(c: RouteCandidate): number {
  const s = straightness(c.path);
  return (
    s * 3 +
    (c.trafficFree ? 1 : 0) +
    (c.greenSpace && c.greenSpace.coverage > 0.8 ? 1.5 : 0) -
    c.roadCrossingCount * 1.5 -
    c.sideJunctionCount * 0.2 -
    c.turnCount * 0.5 -
    c.crossingCount * 0.6 -
    (c.osm.runnability.includes("poor") ? 0.5 : 0)
  );
}
