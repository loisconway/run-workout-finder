import {
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
} from "@/core";
import { buildCandidate, dedupeCandidates } from "./shared";
import type { DistanceProbe } from "./straight";
import { walkDirectional } from "./walk";

export interface OutAndBackSearchOptions {
  /** TOTAL there-and-back lengths to look for. */
  probes: DistanceProbe[];
  /** Interval distance one rep should cover — passed to `repetitionFit`. */
  targetPerRepMeters: number;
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
 * the same way. The outbound leg is half the probed total; the returned
 * candidate's geometry and edge list contain the full there-and-back.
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

  const found: RouteCandidate[] = [];
  const seenTurnarounds = new Set<string>();

  for (const seedId of seedNodeIds) {
    const seed = graph.nodes.get(seedId);
    if (!seed) continue;

    for (const startEdgeId of seed.outEdgeIds) {
      for (const probe of options.probes) {
        const out = walkDirectional(graph, startEdgeId, {
          targetMeters: probe.targetMeters / 2,
          toleranceMeters: probe.toleranceMeters / 2,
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
        const key = [...out.edgeIds]
          .map((id) => graph.edges.get(id)!.sourceEdgeId)
          .sort()
          .join("|");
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
          targetPerRepMeters: options.targetPerRepMeters,
          repeatsSupported: Math.max(1, options.repetitionsHint ?? 1),
        });
        if (candidate.roadCrossingCount > (options.maxRoadCrossings ?? 2)) continue;
        found.push(candidate);
      }
    }
  }

  found.sort((a, b) => outAndBackRank(a) - outAndBackRank(b));
  return dedupeCandidates(found);
}

const FIT_PENALTY: Record<RouteCandidate["repetitionFit"]["quality"], number> = {
  exact: 0,
  "clean-multi-lap": 0.6,
  "slight-partial": 1.4,
  "awkward-partial": 2.5,
  "too-long": 3,
};

/** Ordering for the per-type cap only — NOT a scoring model. */
function outAndBackRank(c: RouteCandidate): number {
  return (
    FIT_PENALTY[c.repetitionFit.quality] +
    Math.max(0, c.repetitionFit.nearestWholeLaps - 1) * 0.5 +
    c.complexity.score * 3 +
    c.roadCrossingCount * 1.5 +
    c.sideJunctionCount * 0.15 +
    (c.trafficFree ? 0 : 0.4) +
    c.distanceFromAnchorMeters * 0.0005 +
    (c.greenSpace ? -0.4 * c.greenSpace.coverage : 0)
  );
}
