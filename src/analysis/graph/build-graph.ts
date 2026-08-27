import type { GraphEdge, GraphNode, RoutableGraph, RunNetwork } from "@/core";
import { endBearing, startBearing } from "@/analysis/geometry/path";

/**
 * `RunNetwork` → `RoutableGraph`.
 *
 * Each undirected network edge becomes two directed graph edges (forward +
 * reverse) cross-linked via `reverseId`. `oneway` (rare for running) produces
 * only the forward edge. Bearings are precomputed so candidate search doesn't
 * recompute geometry on every step.
 *
 * Pure: no I/O, deterministic, cheap to snapshot in tests.
 */
export function buildGraph(network: RunNetwork): RoutableGraph {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();

  for (const n of network.nodes) {
    nodes.set(n.id, { id: n.id, at: n.at, outEdgeIds: [], degree: 0 });
  }

  const ensureNode = (id: string, at: GraphNode["at"]): GraphNode => {
    let node = nodes.get(id);
    if (!node) {
      node = { id, at, outEdgeIds: [], degree: 0 };
      nodes.set(id, node);
    }
    return node;
  };

  for (const e of network.edges) {
    const fwdGeom = e.geometry;
    const revGeom = [...e.geometry].reverse();
    const from = ensureNode(e.fromNodeId, fwdGeom[0]!);
    const to = ensureNode(e.toNodeId, fwdGeom[fwdGeom.length - 1]!);

    const fwdId = `${e.id}:+`;
    const revId = `${e.id}:-`;

    const common = {
      sourceEdgeId: e.id,
      lengthMeters: e.lengthMeters,
      runnability: e.runnability,
      wayKind: e.wayKind,
      surface: e.surface,
      traffic: e.traffic,
      access: e.access,
      isCrossing: e.isCrossing,
      ...(e.lit === undefined ? {} : { lit: e.lit }),
      ...(e.name === undefined ? {} : { name: e.name }),
      ...(e.greenSpaceId === undefined ? {} : { greenSpaceId: e.greenSpaceId }),
    };

    const forward: GraphEdge = {
      id: fwdId,
      fromNodeId: e.fromNodeId,
      toNodeId: e.toNodeId,
      geometry: fwdGeom,
      startBearing: startBearing(fwdGeom),
      endBearing: endBearing(fwdGeom),
      ...common,
      ...(e.oneway ? {} : { reverseId: revId }),
    };
    edges.set(fwdId, forward);
    from.outEdgeIds.push(fwdId);

    if (!e.oneway) {
      const reverse: GraphEdge = {
        id: revId,
        fromNodeId: e.toNodeId,
        toNodeId: e.fromNodeId,
        geometry: revGeom,
        startBearing: startBearing(revGeom),
        endBearing: endBearing(revGeom),
        reverseId: fwdId,
        ...common,
      };
      edges.set(revId, reverse);
      to.outEdgeIds.push(revId);
    }
  }

  // Degree = number of distinct network edges incident to the node.
  const incident = new Map<string, Set<string>>();
  for (const e of network.edges) {
    for (const nodeId of [e.fromNodeId, e.toNodeId]) {
      let set = incident.get(nodeId);
      if (!set) {
        set = new Set();
        incident.set(nodeId, set);
      }
      set.add(e.id);
    }
  }
  for (const [nodeId, set] of incident) {
    const node = nodes.get(nodeId);
    if (node) node.degree = set.size;
  }

  return {
    nodes,
    edges,
    greenSpaces: network.greenSpaces,
    attribution: network.attribution,
  };
}
