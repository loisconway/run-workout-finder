import {
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
} from "@/core";
import { buildCandidate, dedupeCandidates } from "./shared";
import { walkDirectional } from "./walk";

export interface OutAndBackSearchOptions {
  /** TOTAL there-and-back target, metres. */
  targetMeters: number;
  toleranceMeters: number;
  /** Heading change tolerated at a junction on the outbound leg. */
  maxJunctionTurnDeg?: number;
  maxEdgesPerWalk?: number;
  /** Reject if the outbound leg crosses a road more than this many times. */
  maxRoadCrossings?: number;
  /** Reps requested for the step — recorded as `repeatsSupported`. */
  repetitionsHint?: number;
}

/**
 * `out_and_back` candidates: run out along a line to a turnaround and return
 * the same way. The outbound leg is ~half the target; the returned candidate's
 * geometry and edge list contain the full there-and-back.
 *
 * The outbound leg tolerates more turning than a `straight` — a spur path can
 * wind — but every edge must be reversible (no one-way ways).
 */
export function findOutAndBackCandidates(
  graph: RoutableGraph,
  seedNodeIds: string[],
  anchor: LatLng,
  options: OutAndBackSearchOptions,
): RouteCandidate[] {
  const maxJunctionTurnDeg = options.maxJunctionTurnDeg ?? 55;
  const maxEdges = options.maxEdgesPerWalk ?? 20;

  const halfTarget = options.targetMeters / 2;
  const halfTolerance = options.toleranceMeters / 2;

  const found: RouteCandidate[] = [];
  const seenTurnarounds = new Set<string>();

  for (const seedId of seedNodeIds) {
    const seed = graph.nodes.get(seedId);
    if (!seed) continue;

    for (const startEdgeId of seed.outEdgeIds) {
      const out = walkDirectional(graph, startEdgeId, {
        targetMeters: halfTarget,
        toleranceMeters: halfTolerance,
        maxJunctionTurnDeg,
        requireReversible: true,
        maxEdges,
      });
      if (!out) continue;

      const reverseIds: string[] = [];
      let reversible = true;
      for (let i = out.edgeIds.length - 1; i >= 0; i--) {
        const rev = graph.edges.get(out.edgeIds[i]!)?.reverseId;
        if (!rev) {
          reversible = false;
          break;
        }
        reverseIds.push(rev);
      }
      if (!reversible) continue;

      const fullEdgeIds = [...out.edgeIds, ...reverseIds];

      // One out-and-back per outbound corridor (either seed end gives the same).
      const key = [...out.edgeIds].map((id) => graph.edges.get(id)!.sourceEdgeId).sort().join("|");
      if (seenTurnarounds.has(key)) continue;
      seenTurnarounds.add(key);

      const candidate = buildCandidate({
        id: `out_and_back:${out.edgeIds[0]}:${out.edgeIds.length}`,
        type: "out_and_back",
        graph,
        edgeIds: fullEdgeIds,
        // Measure junctions/crossings on the outbound leg — one rep's worth.
        junctionEdgeIds: out.edgeIds,
        anchor,
        repeatsSupported: Math.max(1, options.repetitionsHint ?? 1),
      });
      if (candidate.roadCrossingCount > (options.maxRoadCrossings ?? 2)) continue;
      found.push(candidate);
    }
  }

  found.sort((a, b) => outAndBackRank(b) - outAndBackRank(a));
  return dedupeCandidates(found);
}

function outAndBackRank(c: RouteCandidate): number {
  // The turnaround is one unavoidable ~180° turn; penalise turns beyond that.
  return (
    (c.trafficFree ? 1 : 0) +
    (c.greenSpace && c.greenSpace.coverage > 0.8 ? 1.5 : 0) -
    c.roadCrossingCount * 1.5 -
    c.sideJunctionCount * 0.2 -
    Math.max(0, c.turnCount - 1) * 0.5 -
    c.crossingCount * 0.6 -
    c.distanceFromAnchorMeters * 0.001
  );
}
