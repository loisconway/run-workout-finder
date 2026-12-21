import { describe, expect, it } from "vitest";
import {
  buildSyntheticGraph,
  gridSpec,
  pt,
  straightSpec,
  type NetworkSpec,
} from "@test/fixtures/synthetic";
import { loopOpts } from "@test/fixtures/candidates";
import { findLoopCandidates } from "./loop";
import { seedsNearAnchor } from "./shared";

const opts = loopOpts(800, 64);

describe("findLoopCandidates", () => {
  it("finds an ~800 m block loop in a street grid", () => {
    const graph = buildSyntheticGraph(gridSpec(5, 5, 200)); // one block = 800 m
    const found = findLoopCandidates(graph, ["n0_0", "n1_1", "n2_2"], pt(0, 0), opts);

    expect(found.length).toBeGreaterThanOrEqual(1);
    for (const c of found) {
      expect(c.type).toBe("loop");
      expect(c.distanceMeters).toBeGreaterThanOrEqual(736);
      expect(c.distanceMeters).toBeLessThanOrEqual(864);
      expect(c.edgeIds.length).toBeGreaterThanOrEqual(3);
      // start == end
      expect(c.startPoint.lat).toBeCloseTo(c.endPoint.lat, 6);
      expect(c.startPoint.lng).toBeCloseTo(c.endPoint.lng, 6);
    }
  });

  it("collapses the same block loop discovered from different start nodes", () => {
    const square: NetworkSpec = {
      nodes: { a: pt(0, 0), b: pt(200, 0), c: pt(200, 200), d: pt(0, 200) },
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "c", to: "d" },
        { from: "d", to: "a" },
      ],
    };
    const graph = buildSyntheticGraph(square); // exactly one 800 m loop
    const found = findLoopCandidates(graph, ["a", "b", "c", "d"], pt(0, 0), opts);
    expect(found).toHaveLength(1);
  });

  it("rejects a folded/degenerate 'loop' (a thin sliver triangle)", () => {
    const sliver: NetworkSpec = {
      nodes: { a: pt(0, 0), b: pt(400, 0), c: pt(400, 3) },
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "c", to: "a" },
      ],
    };
    const graph = buildSyntheticGraph(sliver); // perimeter ~803 m, area ~600 m²
    expect(findLoopCandidates(graph, ["a", "b", "c"], pt(0, 0), opts)).toHaveLength(0);
  });

  it("accepts a well-formed triangular loop", () => {
    const tri: NetworkSpec = {
      nodes: { a: pt(0, 0), b: pt(267, 0), c: pt(133, 231) },
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "c", to: "a" },
      ],
    };
    const graph = buildSyntheticGraph(tri);
    const found = findLoopCandidates(graph, ["a", "b", "c"], pt(0, 0), opts);
    expect(found).toHaveLength(1);
    expect(found[0]!.distanceMeters).toBeGreaterThanOrEqual(736);
  });

  it("does not build a loop when none exists (a dead-straight street)", () => {
    const graph = buildSyntheticGraph(straightSpec(12, 100));
    expect(
      findLoopCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts),
    ).toHaveLength(0);
  });

  it("prefers a traffic-free loop over a road loop of the same size", () => {
    // Left block: all paths. Right block (shares the middle edge): residential.
    const spec: NetworkSpec = {
      nodes: {
        a: pt(0, 0), b: pt(200, 0), c: pt(200, 200), d: pt(0, 200),
        e: pt(400, 0), f: pt(400, 200),
      },
      edges: [
        { from: "a", to: "b", wayKind: "path" },
        { from: "b", to: "c", wayKind: "path" },
        { from: "c", to: "d", wayKind: "path" },
        { from: "d", to: "a", wayKind: "path" },
        { from: "b", to: "e", wayKind: "residential" },
        { from: "e", to: "f", wayKind: "residential" },
        { from: "f", to: "c", wayKind: "residential" },
      ],
    };
    const graph = buildSyntheticGraph(spec);
    const found = findLoopCandidates(graph, ["a", "b", "c", "d", "e", "f"], pt(0, 0), opts);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found[0]!.trafficFree).toBe(true);
  });

  it("prefers a loop that stays inside a park", () => {
    // A 200 m square loop of paths, fully inside a park; a residential street
    // grid outside offers same-length block loops too.
    const spec: NetworkSpec = {
      nodes: {
        p0: pt(0, 0), p1: pt(200, 0), p2: pt(200, 200), p3: pt(0, 200),
        r0: pt(0, -200), r1: pt(200, -200),
      },
      edges: [
        { from: "p0", to: "p1", wayKind: "path" },
        { from: "p1", to: "p2", wayKind: "path" },
        { from: "p2", to: "p3", wayKind: "path" },
        { from: "p3", to: "p0", wayKind: "path" },
        { from: "p0", to: "r0", wayKind: "residential" },
        { from: "r0", to: "r1", wayKind: "residential" },
        { from: "r1", to: "p1", wayKind: "residential" },
      ],
      greenSpaces: [
        { name: "Central Park", ring: [pt(-40, -40), pt(240, -40), pt(240, 240), pt(-40, 240)] },
      ],
    };
    const graph = buildSyntheticGraph(spec);
    const found = findLoopCandidates(graph, ["p0", "p1", "p2", "p3", "r0", "r1"], pt(0, 0), opts);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found[0]!.greenSpace?.name).toBe("Central Park");
    expect(found[0]!.greenSpace!.coverage).toBeGreaterThanOrEqual(0.99);
  });

  it("finds loops across a dense grid even when the nearest seed is a dead end", () => {
    // Regression: an exhaustive cycle DFS spent its whole budget fanning out
    // from the first seed and never closed a loop on a dense real street grid.
    const spec = gridSpec(14, 14, 100);
    spec.nodes.spur = pt(-60, -60);
    spec.edges.push({ from: "spur", to: "n0_0" });
    const graph = buildSyntheticGraph(spec);
    const seeds = seedsNearAnchor(graph, pt(-60, -60), 2000); // "spur" first
    const found = findLoopCandidates(graph, seeds, pt(-60, -60), opts);

    expect(found.length).toBeGreaterThanOrEqual(3);
    const starts = new Set(found.map((c) => `${c.startPoint.lat.toFixed(5)},${c.startPoint.lng.toFixed(5)}`));
    expect(starts.size).toBeGreaterThanOrEqual(2); // grown from more than one seed
    for (const c of found) {
      expect(c.distanceMeters).toBeGreaterThanOrEqual(736);
      expect(c.distanceMeters).toBeLessThanOrEqual(864);
    }
  });

  it("returns nothing for an empty graph", () => {
    const graph = buildSyntheticGraph({ nodes: {}, edges: [] });
    expect(findLoopCandidates(graph, [], pt(0, 0), opts)).toHaveLength(0);
  });
});
