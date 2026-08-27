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
