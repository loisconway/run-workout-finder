import {
  type LatLng,
  type RoutableGraph,
  type RouteCandidate,
  haversineMeters,
} from "@/core";
import {
  approxEnclosedAreaSqM,
  buildCandidate,
  dedupeCandidates,
  isRunnableEdge,
  stitchGeometry,
} from "./shared";

export interface LoopSearchOptions {
  targetMeters: number;
  toleranceMeters: number;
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
  const maxSeeds = options.maxSeeds ?? 60;
  const stepBudget = options.stepBudget ?? 150_000;
  const minRatio = options.minAreaPerimeterRatio ?? 2;

  const lower = options.targetMeters - options.toleranceMeters;
  const upper = options.targetMeters + options.toleranceMeters;

  const found: RouteCandidate[] = [];
  const seenCycles = new Set<string>();
  let steps = 0;

  const seeds = seedNodeIds.slice(0, maxSeeds);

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
      const area = approxEnclosedAreaSqM(geom);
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
        if (!edge || !isRunnableEdge(edge)) continue;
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

  found.sort((a, b) => loopRank(a, options.targetMeters) - loopRank(b, options.targetMeters));
  return dedupeCandidates(found);
}

function loopRank(c: RouteCandidate, target: number): number {
  // Lower is better: close to target, few crossings, not excessively twisty.
  return (
    Math.abs(c.distanceMeters - target) * 0.02 +
    c.crossingCount * 3 +
    c.turnCount * 0.3 +
    c.junctionCount * 0.1
  );
}
