import {
  type LatLng,
  type Path,
  type Result,
  type RoutableGraph,
  type Runnability,
  appError,
  err,
  haversineMeters,
  ok,
} from "@/core";
import {
  isRunnableEdge,
  nodeChain,
  stitchGeometry,
} from "@/analysis/candidates/shared";
import { MinHeap } from "@/analysis/graph/min-heap";

/**
 * Pure shortest-path routing over the `RoutableGraph` we already build for
 * candidate search. Used only for warm-up / cool-down routing — interval-venue
 * discovery never touches this. Deterministic, no I/O; wrapped by
 * `geo/routing/GraphRoutingProvider` to satisfy the `RoutingProvider` port.
 */

export interface GraphRoute {
  /** Stitched polyline, `from` → `to`. */
  path: Path;
  /** Real distance run, metres (NOT the penalised search cost). */
  distanceMeters: number;
  /** Directed graph-edge ids traversed, in order. */
  edgeIds: string[];
  /** Node ids visited: `[from, …, to]`. */
  nodeIds: string[];
}

/**
 * Soft preference multipliers on edge length while searching — a quieter path
 * that is slightly longer beats a nasty direct one. They shape the route only;
 * `distanceMeters` is always the true length. `disallowed` edges are excluded
 * outright (they are also already dropped at normalisation).
 */
const RUNNABILITY_PENALTY: Record<Runnability, number> = {
  good: 1,
  ok: 1.15,
  poor: 1.6,
  disallowed: Number.POSITIVE_INFINITY,
};

/** Nearest graph node to a coordinate. `undefined` only for an empty graph. */
export function snapToNode(
  graph: RoutableGraph,
  at: LatLng,
): { nodeId: string; snapMeters: number } | undefined {
  let bestId: string | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const node of graph.nodes.values()) {
    const d = haversineMeters(at, node.at);
    if (d < bestD) {
      bestD = d;
      bestId = node.id;
    }
  }
  return bestId === undefined ? undefined : { nodeId: bestId, snapMeters: Math.round(bestD) };
}

/** Dijkstra between two graph nodes. `not_found` when nothing connects them. */
export function routeOnGraph(
  graph: RoutableGraph,
  fromNodeId: string,
  toNodeId: string,
): Result<GraphRoute> {
  const fromNode = graph.nodes.get(fromNodeId);
  const toNode = graph.nodes.get(toNodeId);
  if (!fromNode) return err(appError("not_found", `unknown from-node ${fromNodeId}`));
  if (!toNode) return err(appError("not_found", `unknown to-node ${toNodeId}`));
  if (fromNodeId === toNodeId) {
    return ok({ path: [fromNode.at], distanceMeters: 0, edgeIds: [], nodeIds: [fromNodeId] });
  }

  const best = new Map<string, number>([[fromNodeId, 0]]);
  const prevEdge = new Map<string, string>();
  const settled = new Set<string>();
  const heap = new MinHeap();
  heap.push(fromNodeId, 0);

  while (heap.size > 0) {
    const { key: u, priority: du } = heap.pop()!;
    if (settled.has(u)) continue;
    settled.add(u);
    if (u === toNodeId) break;

    const node = graph.nodes.get(u);
    if (!node) continue;
    for (const edgeId of node.outEdgeIds) {
      const edge = graph.edges.get(edgeId);
      if (!edge || !isRunnableEdge(edge)) continue;
      const penalty = RUNNABILITY_PENALTY[edge.runnability];
      if (!Number.isFinite(penalty)) continue;
      const cost = du + edge.lengthMeters * penalty;
      if (cost < (best.get(edge.toNodeId) ?? Number.POSITIVE_INFINITY)) {
        best.set(edge.toNodeId, cost);
        prevEdge.set(edge.toNodeId, edgeId);
        heap.push(edge.toNodeId, cost);
      }
    }
  }

  if (!prevEdge.has(toNodeId)) {
    return err(appError("not_found", "no runnable route between the two points"));
  }

  const edgeIds: string[] = [];
  let cursor = toNodeId;
  const guard = graph.edges.size + 1;
  for (let i = 0; i < guard && cursor !== fromNodeId; i++) {
    const edgeId = prevEdge.get(cursor);
    if (!edgeId) return err(appError("not_found", "route reconstruction failed"));
    edgeIds.unshift(edgeId);
    cursor = graph.edges.get(edgeId)!.fromNodeId;
  }

  const distanceMeters = edgeIds.reduce(
    (sum, id) => sum + (graph.edges.get(id)?.lengthMeters ?? 0),
    0,
  );
  return ok({
    path: stitchGeometry(graph, edgeIds),
    distanceMeters: Math.round(distanceMeters),
    edgeIds,
    nodeIds: nodeChain(graph, edgeIds),
  });
}
