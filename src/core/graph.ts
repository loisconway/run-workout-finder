import type { LatLng } from "./geo";
import type {
  PedestrianAccess,
  Runnability,
  SurfaceQuality,
  TrafficExposure,
} from "./network";

/**
 * The routable graph used by candidate search. Built from a `RunNetwork` by
 * `analysis/graph/build-graph`. It is a plain data structure — no methods,
 * no I/O — so it is trivial to snapshot in tests.
 *
 * Edges are stored directed: an undirected way produces two `GraphEdge`s that
 * reference each other via `reverseId`.
 */

export interface GraphNode {
  id: string;
  at: LatLng;
  /** Ids of edges leaving this node. */
  outEdgeIds: string[];
  /** Count of distinct ways meeting here — a proxy for "junction". */
  degree: number;
}

export interface GraphEdge {
  id: string;
  /** Id of the source `NetworkEdge` (multiple graph edges may share one). */
  sourceEdgeId: string;
  fromNodeId: string;
  toNodeId: string;
  lengthMeters: number;
  /** Bearing at the start of this directed edge, degrees from north. */
  startBearing: number;
  /** Bearing at the end of this directed edge, degrees from north. */
  endBearing: number;
  /** The opposite-direction edge, when the way is bidirectional. */
  reverseId?: string;

  runnability: Runnability;
  surface: SurfaceQuality;
  traffic: TrafficExposure;
  access: PedestrianAccess;
  isCrossing: boolean;
}

export interface RoutableGraph {
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  /** Provenance carried through from the network. */
  attribution: string;
}
