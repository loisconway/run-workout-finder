import {
  type GraphEdge,
  type RoutableGraph,
  bearingDeltaDegrees,
} from "@/core";
import { isRunnableEdge } from "./shared";

/**
 * A greedy "keep going roughly straight" walk through the graph, used to build
 * `straight` candidates and the outbound leg of `out_and_back` candidates.
 *
 * At each junction it takes the continuation whose heading deviates least from
 * the current heading, provided that deviation is under `maxJunctionTurnDeg`.
 * It never re-uses an underlying way, never revisits a node, and never makes a
 * U-turn — so the result is always a simple, forward-progressing chain.
 */
export interface WalkOptions {
  targetMeters: number;
  toleranceMeters: number;
  /** Max heading change tolerated when continuing through a junction, degrees. */
  maxJunctionTurnDeg: number;
  /** Require every edge to have a reverse (out-and-back needs to come home). */
  requireReversible: boolean;
  /** Hard cap on edges in a single walk. */
  maxEdges: number;
}

export interface WalkResult {
  edgeIds: string[];
  lengthMeters: number;
}

export function walkDirectional(
  graph: RoutableGraph,
  startEdgeId: string,
  opts: WalkOptions,
): WalkResult | null {
  const start = graph.edges.get(startEdgeId);
  if (!start || !isRunnableEdge(start)) return null;
  if (opts.requireReversible && start.reverseId === undefined) return null;

  const edgeIds: string[] = [startEdgeId];
  const usedSources = new Set<string>([start.sourceEdgeId]);
  const visitedNodes = new Set<string>([start.fromNodeId, start.toNodeId]);
  let length = start.lengthMeters;
  let heading = start.endBearing;
  let tail = start;

  const upper = opts.targetMeters + opts.toleranceMeters;
  const lower = opts.targetMeters - opts.toleranceMeters;

  while (length < lower && edgeIds.length < opts.maxEdges) {
    const node = graph.nodes.get(tail.toNodeId);
    if (!node) break;

    let best: GraphEdge | undefined;
    let bestDelta = Infinity;
    for (const outId of node.outEdgeIds) {
      const out = graph.edges.get(outId);
      if (!out) continue;
      if (out.id === tail.reverseId) continue; // no U-turn
      if (!isRunnableEdge(out)) continue;
      if (opts.requireReversible && out.reverseId === undefined) continue;
      if (usedSources.has(out.sourceEdgeId)) continue;
      if (visitedNodes.has(out.toNodeId)) continue;
      const delta = bearingDeltaDegrees(heading, out.startBearing);
      if (delta > opts.maxJunctionTurnDeg) continue;
      if (delta < bestDelta || (delta === bestDelta && best && out.id < best.id)) {
        best = out;
        bestDelta = delta;
      }
    }

    if (!best) break;
    edgeIds.push(best.id);
    usedSources.add(best.sourceEdgeId);
    visitedNodes.add(best.toNodeId);
    length += best.lengthMeters;
    heading = best.endBearing;
    tail = best;
  }

  // Landed in range.
  if (length >= lower && length <= upper) return { edgeIds, lengthMeters: length };

  // Overshot: try dropping the final edge.
  if (length > upper && edgeIds.length > 1) {
    const trimmed = length - tail.lengthMeters;
    if (trimmed >= lower && trimmed <= upper) {
      return { edgeIds: edgeIds.slice(0, -1), lengthMeters: trimmed };
    }
  }

  return null;
}
