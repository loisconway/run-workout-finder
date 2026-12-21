import {
  type GraphEdge,
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
  bboxContains,
  bboxPad,
  bearingDegrees,
  haversineMeters,
  ringAreaSqM,
} from "@/core";
import {
  buildCandidate,
  centroid,
  dedupeCandidates,
  isRunnableEdge,
  nodeChain,
  stitchGeometry,
} from "./shared";
import { MinHeap } from "@/analysis/graph/min-heap";

export interface LoopSearchOptions {
  /** Generate loops with a circuit anywhere in this range, metres. */
  minMeters: number;
  maxMeters: number;
  /** Interval distance one rep should cover — passed through to `execution`. */
  targetPerRepMeters: number;
  /** Loops recorded per seed node before the search moves on. */
  maxLoopsPerSeed?: number;
  /** Seed nodes to try, after spreading them out across the search area. */
  maxSeeds?: number;
  /**
   * Global budget of settled nodes across every shortest-path search — the
   * search is deterministic and bounded.
   */
  stepBudget?: number;
  /**
   * Reject folded/degenerate loops: enclosed-area ÷ perimeter must exceed this
   * (metres). A circle scores ~r/2; a sliver that doubles back scores ~0.
   */
  minAreaPerimeterRatio?: number;
  /** Loops with centroids closer than this (and similar length) are merged. */
  clusterMeters?: number;
  /** Reps requested for the step — recorded as `repeatsSupported` (laps). */
  repetitionsHint?: number;
}

/** Compass sectors × outbound-distance bands used to pick turnaround points. */
const TURN_SECTORS = 8;
const TURN_BANDS = [0.2, 0.3, 0.4] as const; // × maxMeters for the outbound leg

/**
 * `loop` candidates: simple cycles of about the target length.
 *
 * Built as *out via one way, back via another*: from a seed, a shortest-path
 * tree picks turnaround points spread by bearing and distance; each loop is
 * the shortest path out to a turnaround plus the shortest path back that may
 * not reuse any node or way of the outbound leg. That is a simple cycle by
 * construction and costs a handful of bounded Dijkstra runs per seed — unlike
 * an exhaustive cycle DFS, which on a dense street grid spends its whole
 * budget fanning out from the first seed without ever closing a loop.
 *
 * Constraints that keep loops sane:
 *  - a simple cycle (no repeated node except start = end)
 *  - no underlying way used twice
 *  - at least 3 edges
 *  - not folded flat (area ÷ perimeter test)
 */
export function findLoopCandidates(
  graph: RoutableGraph,
  seedNodeIds: string[],
  anchor: LatLng,
  options: LoopSearchOptions,
): RouteCandidate[] {
  const maxLoopsPerSeed = options.maxLoopsPerSeed ?? 6;
  const maxSeeds = options.maxSeeds ?? 80;
  const stepBudget = options.stepBudget ?? 1_500_000;
  const minRatio = options.minAreaPerimeterRatio ?? 2;

  const lower = options.minMeters;
  const upper = options.maxMeters;
  // Seeds closer than this mostly rediscover each other's loops.
  const seedSpacing = Math.max(60, upper / 5);

  const found: RouteCandidate[] = [];
  const seenCycles = new Set<string>();
  let steps = 0;

  /**
   * Bounded Dijkstra by true length from `fromId`, over allowed runnable edges,
   * skipping blocked nodes / ways. Stops at `toId` when given.
   */
  const shortestTree = (
    fromId: string,
    maxMeters: number,
    allowEdge: (e: GraphEdge) => boolean,
    blockedNodes?: Set<string>,
    blockedSources?: Set<string>,
    toId?: string,
  ): { dist: Map<string, number>; prevEdge: Map<string, string> } => {
    const dist = new Map<string, number>([[fromId, 0]]);
    const prevEdge = new Map<string, string>();
    const settled = new Set<string>();
    const heap = new MinHeap();
    heap.push(fromId, 0);
    while (heap.size > 0 && steps < stepBudget) {
      const { key: u, priority: du } = heap.pop()!;
      if (settled.has(u)) continue;
      settled.add(u);
      steps++;
      if (u === toId) break;
      for (const outId of graph.nodes.get(u)?.outEdgeIds ?? []) {
        const edge = graph.edges.get(outId);
        if (!edge || !isRunnableEdge(edge) || !allowEdge(edge)) continue;
        if (blockedNodes?.has(edge.toNodeId) || blockedSources?.has(edge.sourceEdgeId)) continue;
        const d = du + edge.lengthMeters;
        if (d > maxMeters) continue;
        if (d < (dist.get(edge.toNodeId) ?? Number.POSITIVE_INFINITY)) {
          dist.set(edge.toNodeId, d);
          prevEdge.set(edge.toNodeId, outId);
          heap.push(edge.toNodeId, d);
        }
      }
    }
    return { dist, prevEdge };
  };

  const pathTo = (prevEdge: Map<string, string>, fromId: string, toId: string): string[] => {
    const edgeIds: string[] = [];
    let cursor = toId;
    while (cursor !== fromId) {
      const id = prevEdge.get(cursor);
      if (!id) return [];
      edgeIds.unshift(id);
      cursor = graph.edges.get(id)!.fromNodeId;
    }
    return edgeIds;
  };

  const recordLoop = (seedId: string, edgeIds: string[]): boolean => {
    const sourceKey = [...new Set(edgeIds.map((id) => graph.edges.get(id)!.sourceEdgeId))]
      .sort()
      .join("|");
    if (seenCycles.has(sourceKey)) return false;

    const geom = stitchGeometry(graph, edgeIds);
    const perimeter = geom.reduce(
      (acc, p, i) => (i === 0 ? 0 : acc + haversineMeters(geom[i - 1]!, p)),
      0,
    );
    const area = ringAreaSqM(geom);
    if (perimeter === 0 || area / perimeter < minRatio) return false; // folded / degenerate

    seenCycles.add(sourceKey);
    found.push(
      buildCandidate({
        id: `loop:${seedId}:${edgeIds.length}:${Math.round(perimeter)}`,
        type: "loop",
        graph,
        edgeIds,
        anchor,
        targetPerRepMeters: options.targetPerRepMeters,
        repeatsSupported: Math.max(1, options.repetitionsHint ?? 1),
      }),
    );
    return true;
  };

  /** Turnaround nodes: per (bearing sector, distance band), the closest fit. */
  const turnarounds = (seedAt: LatLng, dist: Map<string, number>): string[] => {
    const best = new Map<string, { id: string; miss: number }>();
    for (const [id, d] of dist) {
      if (d === 0) continue;
      const at = graph.nodes.get(id)!.at;
      const sector = Math.floor(
        (((bearingDegrees(seedAt, at) % 360) + 360) % 360) / (360 / TURN_SECTORS),
      );
      TURN_BANDS.forEach((band, b) => {
        const miss = Math.abs(d - band * upper);
        if (miss > band * upper * 0.5) return;
        const key = `${sector}:${b}`;
        const cur = best.get(key);
        if (!cur || miss < cur.miss || (miss === cur.miss && id < cur.id)) {
          best.set(key, { id, miss });
        }
      });
    }
    return [...best.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v.id);
  };

  /** Build loops through `seeds`, only traversing allowed edges. */
  const runSearch = (seeds: string[], allowEdge: (e: GraphEdge) => boolean): void => {
    for (const seedId of spreadSeeds(graph, seeds, seedSpacing, maxSeeds, allowEdge)) {
      const seed = graph.nodes.get(seedId);
      if (!seed || steps >= stepBudget) continue;

      const out = shortestTree(seedId, upper / 2, allowEdge);
      let loopsHere = 0;
      for (const turnId of turnarounds(seed.at, out.dist)) {
        if (loopsHere >= maxLoopsPerSeed || steps >= stepBudget) break;
        const outbound = pathTo(out.prevEdge, seedId, turnId);
        if (outbound.length === 0) continue;
        const outLen = out.dist.get(turnId)!;

        // Back to the seed without touching the outbound leg.
        const blockedNodes = new Set(nodeChain(graph, outbound));
        blockedNodes.delete(seedId);
        blockedNodes.delete(turnId);
        const blockedSources = new Set(
          outbound.map((id) => graph.edges.get(id)!.sourceEdgeId),
        );
        const back = shortestTree(
          turnId,
          upper - outLen,
          allowEdge,
          blockedNodes,
          blockedSources,
          seedId,
        );
        const backLen = back.dist.get(seedId);
        if (backLen === undefined || outLen + backLen < lower) continue;
        const inbound = pathTo(back.prevEdge, turnId, seedId);
        const edgeIds = [...outbound, ...inbound];
        if (edgeIds.length < 3) continue;
        if (recordLoop(seedId, edgeIds)) loopsHere++;
      }
    }
  };

  // Pass 1 — the general search over every nearby seed.
  runSearch(seedNodeIds, () => true);

  // Pass 2 — for the green spaces nearest the anchor, a search that may only
  // use edges *inside that space*: the best loop that never leaves the park.
  const anchorArea = bboxPad(
    { south: anchor.lat, north: anchor.lat, west: anchor.lng, east: anchor.lng },
    upper,
  );
  const nearbySpaces = graph.greenSpaces
    .filter((s) => bboxesOverlap(s.bbox, anchorArea))
    .map((s) => ({
      s,
      d: haversineMeters(anchor, {
        lat: (s.bbox.south + s.bbox.north) / 2,
        lng: (s.bbox.west + s.bbox.east) / 2,
      }),
    }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 8)
    .map((x) => x.s);

  for (const space of nearbySpaces) {
    if (steps >= stepBudget) break;
    const inSpaceSeeds: string[] = [];
    for (const node of graph.nodes.values()) {
      if (!bboxContains(space.bbox, node.at)) continue;
      if (
        node.outEdgeIds.some((id) => graph.edges.get(id)?.greenSpaceId === space.id)
      ) {
        inSpaceSeeds.push(node.id);
      }
    }
    runSearch(inSpaceSeeds, (e) => e.greenSpaceId === space.id);
  }

  found.sort((a, b) => loopRank(a) - loopRank(b));
  return clusterLoops(dedupeCandidates(found), options.clusterMeters ?? 90);
}

/**
 * Thin a nearest-first seed list so no two kept seeds sit within `spacing` of
 * each other — loops get grown across the whole search area, not just from the
 * few nodes right next to the anchor. A seed needs two usable neighbours: a
 * dead end can never be on a loop.
 */
function spreadSeeds(
  graph: RoutableGraph,
  seeds: string[],
  spacing: number,
  max: number,
  allowEdge: (e: GraphEdge) => boolean,
): string[] {
  const kept: Array<{ id: string; at: LatLng }> = [];
  for (const id of seeds) {
    if (kept.length >= max) break;
    const node = graph.nodes.get(id);
    if (!node) continue;
    const at = node.at;
    const neighbours = new Set<string>();
    for (const outId of node.outEdgeIds) {
      const e = graph.edges.get(outId);
      if (e && isRunnableEdge(e) && allowEdge(e)) neighbours.add(e.toNodeId);
    }
    if (neighbours.size < 2) continue;
    if (kept.some((k) => haversineMeters(k.at, at) < spacing)) continue;
    kept.push({ id, at });
  }
  return kept.map((k) => k.id);
}

function bboxesOverlap(
  a: { south: number; west: number; north: number; east: number },
  b: { south: number; west: number; north: number; east: number },
): boolean {
  return (
    a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south
  );
}

/**
 * Collapse loops that occupy the same patch of ground (centroids within
 * `meters`, similar length) — several ways round the same park become one.
 * Keeps the best-ranked (input is already sorted best-first).
 */
function clusterLoops(loops: RouteCandidate[], meters: number): RouteCandidate[] {
  const kept: RouteCandidate[] = [];
  for (const loop of loops) {
    const c = centroid(loop.path);
    const clash = kept.some((k) => {
      const kc = centroid(k.path);
      return (
        haversineMeters(c, kc) < meters &&
        Math.abs(k.distanceMeters - loop.distanceMeters) < meters
      );
    });
    if (!clash) kept.push(loop);
  }
  return kept;
}

const FIT_PENALTY: Record<RouteCandidate["execution"]["best"]["quality"], number> = {
  exact: 0,
  "clean-multi-lap": 0.4,
  "slight-partial": 1.2,
  "awkward-partial": 2.5,
  "too-long": 3,
};

/**
 * Ordering used only to decide which loops survive the per-type cap — NOT a
 * scoring model. Complexity dominates so a convoluted loop can't be rescued by
 * green-space coverage; the park nudge is small and deliberate.
 */
function loopRank(c: RouteCandidate): number {
  return (
    FIT_PENALTY[c.execution.best.quality] +
    c.complexity.score * 3 +
    c.roadCrossingCount * 1.5 +
    (c.trafficFree ? 0 : 0.5) +
    (c.greenSpace ? -0.5 * c.greenSpace.coverage : 0)
  );
}
