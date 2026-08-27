import { describe, expect, it } from "vitest";
import { buildSyntheticGraph, gridSpec, pt, straightSpec } from "@test/fixtures/synthetic";
import {
  approxEnclosedAreaSqM,
  dedupeCandidates,
  seedsNearAnchor,
  stitchGeometry,
} from "./shared";
import { findStraightCandidates } from "./straight";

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

describe("approxEnclosedAreaSqM", () => {
  it("is ~0 for a straight there-and-back and large for a square", () => {
    const backAndForth = [pt(0, 0), pt(100, 0), pt(200, 0), pt(100, 0), pt(0, 0)];
    expect(approxEnclosedAreaSqM(backAndForth)).toBeLessThan(50);

    const square = [pt(0, 0), pt(200, 0), pt(200, 200), pt(0, 200)];
    expect(approxEnclosedAreaSqM(square)).toBeGreaterThan(35_000);
  });
});

describe("dedupeCandidates", () => {
  it("collapses the same stretch discovered from several seeds", () => {
    const graph = buildSyntheticGraph(straightSpec(10, 100));
    // Every interior node seeds the same ~800 m line in both directions.
    const seeds = [...graph.nodes.keys()];
    const raw = findStraightCandidates(graph, seeds, pt(0, 0), {
      targetMeters: 800,
      toleranceMeters: 64,
    });
    // Despite many seeds, the single street yields exactly one candidate.
    expect(raw).toHaveLength(1);
    expect(dedupeCandidates(raw)).toHaveLength(1);
  });
});
