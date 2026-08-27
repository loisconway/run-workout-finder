import {
  type CandidateOsmSummary,
  type GraphEdge,
  type LatLng,
  type Path,
  type RoutableGraph,
  type RouteCandidate,
  type RouteType,
  type Runnability,
  type SurfaceQuality,
  type TrafficExposure,
  haversineMeters,
  pathLengthMeters,
  toRadians,
} from "@/core";
import { countTurns } from "@/analysis/geometry/path";

/**
 * Building blocks shared by the straight / out-and-back / loop searches.
 * Everything here is pure and deterministic.
 */

/** A directed edge is usable if we have no positive evidence against it. */
export function isRunnableEdge(edge: GraphEdge): boolean {
  return edge.runnability !== "disallowed" && edge.access !== "no";
}

/** Stitch directed-edge geometries into one polyline (shared vertices dropped). */
export function stitchGeometry(graph: RoutableGraph, edgeIds: string[]): Path {
  const out: Path = [];
  for (const id of edgeIds) {
    const edge = graph.edges.get(id);
    if (!edge) continue;
    const geom = edge.geometry;
    for (let i = 0; i < geom.length; i++) {
      if (out.length > 0 && i === 0) continue; // shared with previous edge's end
      out.push(geom[i]!);
    }
  }
  return out;
}

/** Ordered node-id list for a directed-edge chain: [from0, to0, to1, …]. */
export function nodeChain(graph: RoutableGraph, edgeIds: string[]): string[] {
  const out: string[] = [];
  for (const id of edgeIds) {
    const edge = graph.edges.get(id);
    if (!edge) continue;
    if (out.length === 0) out.push(edge.fromNodeId);
    out.push(edge.toNodeId);
  }
  return out;
}

/** Node ids within `radiusMeters` of `anchor`, nearest first (deterministic). */
export function seedsNearAnchor(
  graph: RoutableGraph,
  anchor: LatLng,
  radiusMeters: number,
): string[] {
  const scored: Array<{ id: string; d: number }> = [];
  for (const node of graph.nodes.values()) {
    const d = haversineMeters(anchor, node.at);
    if (d <= radiusMeters) scored.push({ id: node.id, d });
  }
  scored.sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
  return scored.map((s) => s.id);
}

/** Minimum distance from `anchor` to any vertex of `path`, metres (approx). */
export function distanceToPath(anchor: LatLng, path: Path): number {
  let min = Infinity;
  for (const p of path) {
    const d = haversineMeters(anchor, p);
    if (d < min) min = d;
  }
  return Number.isFinite(min) ? min : 0;
}

/** Junctions (degree ≥ 3) passed *through* — first/last nodes excluded. */
export function junctionCount(graph: RoutableGraph, nodeIds: string[]): number {
  let n = 0;
  for (let i = 1; i < nodeIds.length - 1; i++) {
    const node = graph.nodes.get(nodeIds[i]!);
    if (node && node.degree >= 3) n++;
  }
  return n;
}

function distinct<T>(values: T[]): T[] {
  return [...new Set(values)];
}

export function osmSummary(edges: GraphEdge[]): CandidateOsmSummary {
  const surfaces = distinct(edges.map((e) => e.surface)) as SurfaceQuality[];
  const traffic = distinct(edges.map((e) => e.traffic)) as TrafficExposure[];
  const runnability = distinct(edges.map((e) => e.runnability)) as Runnability[];

  const wayNames: string[] = [];
  for (const e of edges) {
    if (e.name && !wayNames.includes(e.name)) wayNames.push(e.name);
  }

  const litValues = distinct(edges.map((e) => e.lit));
  const lit =
    litValues.length === 1 && typeof litValues[0] === "boolean"
      ? litValues[0]
      : undefined;

  return {
    surfaces,
    traffic,
    runnability,
    wayNames,
    ...(lit === undefined ? {} : { lit }),
  };
}

/**
 * Signed area of a polyline treated as a closed ring, square metres, via a
 * local equirectangular projection. Used only to reject folded/degenerate
 * loops — not presented to users.
 */
export function approxEnclosedAreaSqM(path: Path): number {
  if (path.length < 3) return 0;
  const lat0 = toRadians(path[0]!.lat);
  const mPerDegLat = 111_132;
  const mPerDegLng = 111_320 * Math.cos(lat0);
  const xy = path.map((p) => ({
    x: (p.lng - path[0]!.lng) * mPerDegLng,
    y: (p.lat - path[0]!.lat) * mPerDegLat,
  }));
  let area = 0;
  for (let i = 0; i < xy.length; i++) {
    const a = xy[i]!;
    const b = xy[(i + 1) % xy.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

export interface BuildCandidateArgs {
  id: string;
  type: RouteType;
  graph: RoutableGraph;
  /** Directed graph-edge ids, in traversal order. */
  edgeIds: string[];
  anchor: LatLng;
  repeatsSupported: number;
}

/** Assemble a `RouteCandidate` (with all derived metadata) from an edge chain. */
export function buildCandidate(args: BuildCandidateArgs): RouteCandidate {
  const { graph, edgeIds, anchor, id, type, repeatsSupported } = args;
  const edges = edgeIds
    .map((eid) => graph.edges.get(eid))
    .filter((e): e is GraphEdge => e !== undefined);

  const path = stitchGeometry(graph, edgeIds);
  const nodeIds = nodeChain(graph, edgeIds);
  const distanceMeters = pathLengthMeters(path);

  const sourceEdgeIds: string[] = [];
  for (const e of edges) {
    if (!sourceEdgeIds.includes(e.sourceEdgeId)) sourceEdgeIds.push(e.sourceEdgeId);
  }

  return {
    id,
    type,
    path,
    distanceMeters,
    startPoint: path[0] ?? anchor,
    endPoint: path[path.length - 1] ?? anchor,
    edgeIds,
    sourceEdgeIds,
    repeatsSupported,
    osm: osmSummary(edges),
    turnCount: countTurns(path, 45),
    crossingCount: edges.filter((e) => e.isCrossing).length,
    junctionCount: junctionCount(graph, nodeIds),
    distanceFromAnchorMeters: Math.round(distanceToPath(anchor, path)),
  };
}

/** True when `value` is within `±tolerance` of `target`. */
export function withinTolerance(
  value: number,
  target: number,
  tolerance: number,
): boolean {
  return Math.abs(value - target) <= tolerance;
}

/**
 * Drop near-duplicate candidates *within a type*. Two candidates duplicate when
 * their underlying-way sets overlap heavily (Jaccard ≥ `threshold`) — a street
 * walked from both ends, or from several nearby seeds, collapses to one.
 * Assumes `candidates` is already in preference order (best kept).
 */
export function dedupeCandidates(
  candidates: RouteCandidate[],
  threshold = 0.6,
): RouteCandidate[] {
  const kept: RouteCandidate[] = [];
  const keptSets: Array<Set<string>> = [];

  for (const c of candidates) {
    const set = new Set(c.sourceEdgeIds);
    let dup = false;
    for (let i = 0; i < kept.length; i++) {
      if (kept[i]!.type !== c.type) continue;
      const other = keptSets[i]!;
      let inter = 0;
      for (const s of set) if (other.has(s)) inter++;
      const union = set.size + other.size - inter;
      if (union > 0 && inter / union >= threshold) {
        dup = true;
        break;
      }
    }
    if (!dup) {
      kept.push(c);
      keptSets.push(set);
    }
  }
  return kept;
}
