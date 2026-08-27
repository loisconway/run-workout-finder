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
  type RouteGreenSpace,
  type WayKind,
  haversineMeters,
  pathLengthMeters,
  ringAreaSqM,
} from "@/core";
import { countTurns, straightness } from "@/analysis/geometry/path";
import { computeComplexity } from "./complexity";
import { computeRepetitionFit } from "./repetition-fit";

/** Residential streets and bigger — ways the runner has to cross. */
export function isRoadKind(kind: WayKind): boolean {
  return kind === "residential" || kind === "through-road";
}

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

/** Signed smallest angle from bearing `a` to bearing `b`, degrees in (-180, 180]. */
function signedBearingDelta(a: number, b: number): number {
  return ((b - a + 540) % 360) - 180;
}

export interface InterruptionMetrics {
  roadCrossings: number;
  sideJunctions: number;
}

/**
 * Walk the interior nodes of a route and, at each, look at the roads that
 * branch off. A road on *both* sides (or one running straight through) means
 * the runner crosses traffic — a real interruption. A road on one side only is
 * a turning they pass. Path-to-path junctions are ignored entirely.
 *
 * `cyclic` treats the chain as a closed loop (every node has a predecessor).
 */
export function interruptionMetrics(
  graph: RoutableGraph,
  edgeIds: string[],
  cyclic: boolean,
): InterruptionMetrics {
  const edges = edgeIds
    .map((id) => graph.edges.get(id))
    .filter((e): e is GraphEdge => e !== undefined);
  if (edges.length < 2) return { roadCrossings: 0, sideJunctions: 0 };

  let roadCrossings = 0;
  let sideJunctions = 0;

  // Interior node k sits between edges[k-1] and edges[k]. A loop also has a
  // node at k = 0 (between the last edge and the first).
  const n = edges.length;
  for (let k = cyclic ? 0 : 1; k <= n - 1; k++) {
    const incoming = edges[(k - 1 + n) % n]!;
    const outgoing = edges[k % n]!;
    const node = graph.nodes.get(incoming.toNodeId);
    if (!node) continue;

    const heading = incoming.endBearing;
    const skip = new Set<string>([outgoing.id]);
    if (incoming.reverseId) skip.add(incoming.reverseId);

    let left = false;
    let right = false;
    let through = false;
    for (const bId of node.outEdgeIds) {
      if (skip.has(bId)) continue;
      const branch = graph.edges.get(bId);
      if (!branch || !isRoadKind(branch.wayKind)) continue;
      const rel = signedBearingDelta(heading, branch.startBearing);
      const abs = Math.abs(rel);
      if (abs >= 150) through = true;
      else if (rel >= 20) right = true;
      else if (rel <= -20) left = true;
    }

    if (through || (left && right)) roadCrossings++;
    else if (left || right) sideJunctions++;
  }

  return { roadCrossings, sideJunctions };
}

/** Mean position of a polyline's vertices — cheap centroid for clustering. */
export function centroid(path: Path): LatLng {
  let lat = 0;
  let lng = 0;
  for (const p of path) {
    lat += p.lat;
    lng += p.lng;
  }
  return { lat: lat / path.length, lng: lng / path.length };
}

/**
 * Polsby–Popper compactness of a closed path: `4π·area / perimeter²`.
 * 1.0 is a circle; a thin sliver tends to 0. Used to prefer simple loops.
 */
export function loopCompactness(path: Path): number {
  const perimeter = pathLengthMeters(path);
  if (perimeter === 0) return 0;
  return (4 * Math.PI * ringAreaSqM(path)) / (perimeter * perimeter);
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

export interface BuildCandidateArgs {
  id: string;
  type: RouteType;
  graph: RoutableGraph;
  /** Directed graph-edge ids, in traversal order. */
  edgeIds: string[];
  /**
   * Sub-chain to measure junctions/crossings on — one rep's worth. Defaults to
   * `edgeIds`; `out_and_back` passes just the outbound leg so a crossing isn't
   * counted twice.
   */
  junctionEdgeIds?: string[];
  anchor: LatLng;
  repeatsSupported: number;
  /** Interval distance one rep should cover — for `repetitionFit`. */
  targetPerRepMeters: number;
}

/** Assemble a `RouteCandidate` (with all derived metadata) from an edge chain. */
export function buildCandidate(args: BuildCandidateArgs): RouteCandidate {
  const { graph, edgeIds, anchor, id, type, repeatsSupported } = args;
  const junctionEdgeIds = args.junctionEdgeIds ?? edgeIds;
  const edges = edgeIds
    .map((eid) => graph.edges.get(eid))
    .filter((e): e is GraphEdge => e !== undefined);
  const junctionEdges = junctionEdgeIds
    .map((eid) => graph.edges.get(eid))
    .filter((e): e is GraphEdge => e !== undefined);

  const path = stitchGeometry(graph, edgeIds);
  const nodeIds = nodeChain(graph, junctionEdgeIds);
  const distanceMeters = pathLengthMeters(path);

  const sourceEdgeIds: string[] = [];
  for (const e of edges) {
    if (!sourceEdgeIds.includes(e.sourceEdgeId)) sourceEdgeIds.push(e.sourceEdgeId);
  }

  const { roadCrossings, sideJunctions } = interruptionMetrics(
    graph,
    junctionEdgeIds,
    type === "loop",
  );
  const runsOnRoad = junctionEdges.some((e) => isRoadKind(e.wayKind));
  const greenSpace = dominantGreenSpace(graph, edges);

  const turnCount = countTurns(path, 45);
  const junctions = junctionCount(graph, nodeIds);
  // Regularity: compactness for loops; straightness of the outbound leg for
  // out-and-backs (the full path doubles back by design); straightness for
  // straights.
  const regularity =
    type === "loop"
      ? loopCompactness(path)
      : type === "out_and_back"
        ? straightness(stitchGeometry(graph, junctionEdgeIds))
        : straightness(path);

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
    ...(greenSpace ? { greenSpace } : {}),
    repetitionFit: computeRepetitionFit(type, distanceMeters, args.targetPerRepMeters),
    complexity: computeComplexity({
      path,
      type,
      distanceMeters,
      turnCount,
      junctionCount: junctions,
      roadCrossingCount: roadCrossings,
      regularity,
    }),
    turnCount,
    crossingCount: junctionEdges.filter((e) => e.isCrossing).length,
    junctionCount: junctions,
    roadCrossingCount: roadCrossings,
    sideJunctionCount: sideJunctions,
    trafficFree: !runsOnRoad && roadCrossings === 0,
    distanceFromAnchorMeters: Math.round(distanceToPath(anchor, path)),
  };
}

/**
 * The green space covering the most of a route, if it covers at least half.
 * `coverage` is by length, so a loop entirely inside a park scores ~1.0.
 */
export function dominantGreenSpace(
  graph: RoutableGraph,
  edges: GraphEdge[],
): RouteGreenSpace | undefined {
  if (graph.greenSpaces.length === 0) return undefined;
  let total = 0;
  const bySpace = new Map<string, number>();
  for (const e of edges) {
    total += e.lengthMeters;
    if (e.greenSpaceId) {
      bySpace.set(e.greenSpaceId, (bySpace.get(e.greenSpaceId) ?? 0) + e.lengthMeters);
    }
  }
  if (total === 0) return undefined;

  let bestId: string | undefined;
  let bestLen = 0;
  for (const [id, len] of bySpace) {
    if (len > bestLen) {
      bestLen = len;
      bestId = id;
    }
  }
  if (!bestId) return undefined;
  const coverage = bestLen / total;
  if (coverage < 0.5) return undefined;

  const space = graph.greenSpaces.find((s) => s.id === bestId);
  if (!space) return undefined;
  return {
    id: space.id,
    ...(space.name ? { name: space.name } : {}),
    kind: space.kind,
    coverage: Math.round(coverage * 100) / 100,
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
