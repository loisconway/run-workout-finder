import { describe, expect, it } from "vitest";
import {
  buildSyntheticGraph,
  gridSpec,
  pt,
  straightSpec,
  type NetworkSpec,
} from "@test/fixtures/synthetic";
import { ringAreaSqM } from "@/core";
import { straightOpts } from "@test/fixtures/candidates";
import {
  computeInterruption,
  dedupeCandidates,
  interruptionMetrics,
  seedsNearAnchor,
  stitchGeometry,
} from "./shared";
import { findStraightCandidates } from "./straight";

function forwardChain(graph: ReturnType<typeof buildSyntheticGraph>, nodes: string[]): string[] {
  const ids: string[] = [];
  for (let i = 0; i + 1 < nodes.length; i++) {
    ids.push(
      [...graph.edges.values()].find(
        (e) => e.fromNodeId === nodes[i] && e.toNodeId === nodes[i + 1],
      )!.id,
    );
  }
  return ids;
}

describe("stitchGeometry", () => {
  it("joins directed edges into one polyline without duplicating shared vertices", () => {
    const graph = buildSyntheticGraph(straightSpec(3, 100));
    const forward = (from: string, to: string) =>
      [...graph.edges.values()].find((e) => e.fromNodeId === from && e.toNodeId === to)!.id;
    const ids = [forward("s0", "s1"), forward("s1", "s2"), forward("s2", "s3")];

    const geom = stitchGeometry(graph, ids);
    expect(geom).toHaveLength(4); // s0,s1,s2,s3 — shared vertices dropped
  });
});

describe("seedsNearAnchor", () => {
  it("returns nodes within radius, nearest first, deterministically", () => {
    const graph = buildSyntheticGraph(gridSpec(5, 5, 100));
    const seeds = seedsNearAnchor(graph, pt(0, 0), 250);
    expect(seeds[0]).toBe("n0_0");
    // (0,0) neighbours at 100 m come before the 200 m ring.
    expect(seeds.slice(0, 3)).toContain("n1_0");
    expect(seeds).not.toContain("n4_4"); // ~566 m away
    expect(seeds).toEqual(seedsNearAnchor(graph, pt(0, 0), 250)); // stable
  });
});

describe("ringAreaSqM (loop degeneracy check)", () => {
  it("is ~0 for a straight there-and-back and large for a square", () => {
    const backAndForth = [pt(0, 0), pt(100, 0), pt(200, 0), pt(100, 0), pt(0, 0)];
    expect(ringAreaSqM(backAndForth)).toBeLessThan(50);

    const square = [pt(0, 0), pt(200, 0), pt(200, 200), pt(0, 200)];
    expect(ringAreaSqM(square)).toBeGreaterThan(35_000);
  });
});

describe("interruptionMetrics", () => {
  // A footpath running W→E; residential roads meet it along the way.
  const spec: NetworkSpec = {
    nodes: {
      p0: pt(0, 0),
      p1: pt(200, 0),
      p2: pt(400, 0),
      p3: pt(600, 0),
      north1: pt(200, 120),
      north2: pt(400, 120),
      south2: pt(400, -120),
    },
    edges: [
      { from: "p0", to: "p1", wayKind: "path" },
      { from: "p1", to: "p2", wayKind: "path" },
      { from: "p2", to: "p3", wayKind: "path" },
      { from: "p1", to: "north1", wayKind: "residential" }, // T from one side
      { from: "p2", to: "north2", wayKind: "residential" }, // road crosses here…
      { from: "p2", to: "south2", wayKind: "residential" }, // …on both sides
    ],
  };

  it("counts a road on both sides of a node as a crossing", () => {
    const graph = buildSyntheticGraph(spec);
    const m = interruptionMetrics(graph, forwardChain(graph, ["p0", "p1", "p2", "p3"]), false);
    expect(m.roadCrossings).toBe(1); // at p2
    expect(m.sideJunctions).toBe(1); // at p1
  });

  it("ignores path-to-path junctions entirely", () => {
    const graph = buildSyntheticGraph(gridSpec(6, 3, 150, "path"));
    const m = interruptionMetrics(graph, forwardChain(graph, ["n0_1", "n1_1", "n2_1", "n3_1"]), false);
    expect(m.roadCrossings).toBe(0);
    expect(m.sideJunctions).toBe(0);
  });
});

describe("computeInterruption", () => {
  // 800 m footpath p0..p8 (100 m edges). Roads cross at chosen points.
  function pathWithRoadsAt(crossAt: number[]): ReturnType<typeof buildSyntheticGraph> {
    const nodes: Record<string, ReturnType<typeof pt>> = {};
    const edges: NetworkSpec["edges"] = [];
    for (let i = 0; i <= 8; i++) nodes[`p${i}`] = pt(i * 100, 0);
    for (let i = 0; i < 8; i++) edges.push({ from: `p${i}`, to: `p${i + 1}`, wayKind: "path" });
    for (const i of crossAt) {
      nodes[`n${i}`] = pt(i * 100, 90);
      nodes[`s${i}`] = pt(i * 100, -90);
      edges.push({ from: `p${i}`, to: `n${i}`, wayKind: "residential" });
      edges.push({ from: `p${i}`, to: `s${i}`, wayKind: "residential" });
    }
    return buildSyntheticGraph({ nodes, edges });
  }
  const chain = (g: ReturnType<typeof buildSyntheticGraph>) =>
    forwardChain(g, ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"]);

  it("distinguishes '2 crossings near the end' from 'a crossing every 100 m'", () => {
    const nearEnd = computeInterruption(pathWithRoadsAt([6, 7]), chain(pathWithRoadsAt([6, 7])), false);
    const frequent = computeInterruption(
      pathWithRoadsAt([2, 3, 4, 5, 6]),
      chain(pathWithRoadsAt([2, 3, 4, 5, 6])),
      false,
    );
    expect(nearEnd.longestUninterruptedMeters).toBeGreaterThan(550);
    expect(frequent.longestUninterruptedMeters).toBeLessThan(300);
    expect(frequent.interruptionCount).toBeGreaterThan(nearEnd.interruptionCount);
  });

  it("a clean footpath is one uninterrupted stretch", () => {
    const g = pathWithRoadsAt([]);
    const p = computeInterruption(g, chain(g), false);
    expect(p.interruptionCount).toBe(0);
    expect(p.longestUninterruptedFraction).toBe(1);
  });
});

describe("dedupeCandidates", () => {
  it("collapses the same stretch discovered from several seeds", () => {
    const graph = buildSyntheticGraph(straightSpec(10, 100));
    // Every interior node seeds the same ~800 m line in both directions.
    const seeds = [...graph.nodes.keys()];
    const raw = findStraightCandidates(graph, seeds, pt(0, 0), straightOpts(800, 64));
    // Despite many seeds, the single street yields exactly one candidate.
    expect(raw).toHaveLength(1);
    expect(dedupeCandidates(raw)).toHaveLength(1);
  });
});
