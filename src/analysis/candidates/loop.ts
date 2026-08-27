import {
  type GraphEdge,
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
  bboxContains,
  bboxPad,
  haversineMeters,
  ringAreaSqM,
} from "@/core";
import {
  buildCandidate,
  centroid,
  dedupeCandidates,
  isRunnableEdge,
  loopCompactness,
  stitchGeometry,
} from "./shared";

export interface LoopSearchOptions {
  /** Generate loops with a circuit anywhere in this range, metres. */
  minMeters: number;
  maxMeters: number;
  /** Interval distance one rep should cover — passed through to `execution`. */
  targetPerRepMeters: number;
  /** Max directed edges in a loop (keeps cycles simple). */
  maxEdges?: number;
  /** Loops recorded per seed node before the search moves on. */
  maxLoopsPerSeed?: number;
  /** Seed nodes to try (already nearest-first). */
  maxSeeds?: number;
  /** Global DFS step budget — the search is deterministic and bounded. */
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

/**
 * `loop` candidates: simple cycles of about the target length. This is a
 * deliberately un-optimised bounded depth-first search — enough to learn
 * whether usable loops exist in real data, not a polished loop planner.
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
  const maxEdges = options.maxEdges ?? 22;
  const maxLoopsPerSeed = options.maxLoopsPerSeed ?? 4;
  const maxSeeds = options.maxSeeds ?? 45;
  const stepBudget = options.stepBudget ?? 160_000;
  const minRatio = options.minAreaPerimeterRatio ?? 2;

  const lower = options.minMeters;
  const upper = options.maxMeters;

  const found: RouteCandidate[] = [];
  const seenCycles = new Set<string>();
  let steps = 0;

  /** Run the bounded cycle DFS from `seeds`, only traversing allowed edges. */
  const runSearch = (
    seeds: string[],
    allowEdge: (e: GraphEdge) => boolean,
  ): void => {
   for (const seedId of seeds) {
    const seed = graph.nodes.get(seedId);
    if (!seed || steps >= stepBudget) continue;

    let loopsHere = 0;
    const usedSources = new Set<string>();
    const visited = new Set<string>([seedId]);

    const recordLoop = (edgeIds: string[]): void => {
      const sourceKey = [...new Set(edgeIds.map((id) => graph.edges.get(id)!.sourceEdgeId))]
        .sort()
        .join("|");
      if (seenCycles.has(sourceKey)) return;

      const geom = stitchGeometry(graph, edgeIds);
      const perimeter = geom.reduce(
        (acc, p, i) => (i === 0 ? 0 : acc + haversineMeters(geom[i - 1]!, p)),
        0,
      );
      const area = ringAreaSqM(geom);
      if (perimeter === 0 || area / perimeter < minRatio) return; // folded / degenerate

      seenCycles.add(sourceKey);
      loopsHere++;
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
    };

    const visit = (nodeId: string, edgeIds: string[], length: number): void => {
      if (loopsHere >= maxLoopsPerSeed || steps >= stepBudget) return;
      const node = graph.nodes.get(nodeId);
      if (!node) return;

      for (const outId of node.outEdgeIds) {
        if (loopsHere >= maxLoopsPerSeed || steps >= stepBudget) return;
        steps++;
        const edge = graph.edges.get(outId);
        if (!edge || !isRunnableEdge(edge) || !allowEdge(edge)) continue;
        if (usedSources.has(edge.sourceEdgeId)) continue;

        const nextLen = length + edge.lengthMeters;
        if (nextLen > upper) continue;

        if (edge.toNodeId === seedId) {
          if (edgeIds.length + 1 >= 3 && nextLen >= lower) {
            recordLoop([...edgeIds, outId]);
          }
          continue;
        }
        if (visited.has(edge.toNodeId)) continue;
        if (edgeIds.length + 1 >= maxEdges) continue;

        // Prune: can we still close the loop within budget?
        const straightHome = haversineMeters(
          graph.nodes.get(edge.toNodeId)!.at,
          seed.at,
        );
        if (nextLen + straightHome > upper) continue;

        visited.add(edge.toNodeId);
        usedSources.add(edge.sourceEdgeId);
        visit(edge.toNodeId, [...edgeIds, outId], nextLen);
        visited.delete(edge.toNodeId);
        usedSources.delete(edge.sourceEdgeId);
      }
    };

    visit(seedId, [], 0);
   }
  };

  // Pass 1 — the general search over every nearby seed.
  runSearch(seedNodeIds.slice(0, maxSeeds), () => true);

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
    runSearch(inSpaceSeeds.slice(0, maxSeeds), (e) => e.greenSpaceId === space.id);
  }

  found.sort((a, b) => loopRank(a) - loopRank(b));
  return clusterLoops(dedupeCandidates(found), options.clusterMeters ?? 90);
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
