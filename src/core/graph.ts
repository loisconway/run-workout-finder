import type { LatLng, Path } from "./geo";
import type {
  PedestrianAccess,
  Runnability,
  SurfaceQuality,
  TrafficExposure,
  WayKind,
} from "./network";
import type { GreenSpace } from "./green";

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
  /**
   * Full geometry of this directed edge, `fromNode` → `toNode`, including
   * intermediate shape points. The reverse edge carries the same line reversed.
   * Candidate search stitches these together to preserve real route geometry.
   */
  geometry: Path;
  /** Bearing at the start of this directed edge, degrees from north. */
  startBearing: number;
  /** Bearing at the end of this directed edge, degrees from north. */
  endBearing: number;
  /** The opposite-direction edge, when the way is bidirectional. */
  reverseId?: string;

  runnability: Runnability;
  wayKind: WayKind;
  surface: SurfaceQuality;
  traffic: TrafficExposure;
  access: PedestrianAccess;
  isCrossing: boolean;
  /** Street lighting, when the underlying way says. */
  lit?: boolean;
  /** Name of the underlying way, if any. */
  name?: string;
  /** Id of the green space this edge lies within, if any. */
  greenSpaceId?: string;
}

export interface RoutableGraph {
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  /** Green spaces in the area, carried through from the network. */
  greenSpaces: GreenSpace[];
  /** Provenance carried through from the network. */
  attribution: string;
}
