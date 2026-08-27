import { describe, expect, it } from "vitest";
import {
  buildSyntheticGraph,
  gridSpec,
  pt,
  straightSpec,
  type NetworkSpec,
} from "@test/fixtures/synthetic";
import { straightOpts } from "@test/fixtures/candidates";
import { findStraightCandidates } from "./straight";

const opts = straightOpts(800, 64);

describe("findStraightCandidates", () => {
  it("finds an ~800 m straight along a continuous street", () => {
    const graph = buildSyntheticGraph(straightSpec(12, 100));
    const found = findStraightCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts);

    expect(found.length).toBeGreaterThanOrEqual(1);
    const c = found[0]!;
    expect(c.type).toBe("straight");
    expect(c.distanceMeters).toBeGreaterThanOrEqual(736);
    expect(c.distanceMeters).toBeLessThanOrEqual(864);
    expect(c.turnCount).toBe(0);
    expect(c.path.length).toBeGreaterThan(2);
    expect(c.osm.wayNames).toEqual(["High Street"]);
  });

  it("respects the distance tolerance", () => {
    const graph = buildSyntheticGraph(straightSpec(12, 100));
    // 100 m granularity can't land within ±20 m of 850 m.
    const tight = findStraightCandidates(
      graph,
      [...graph.nodes.keys()],
      pt(0, 0),
      straightOpts(850, 20),
    );
    expect(tight).toHaveLength(0);
  });

  it("continues straight through a crossroads rather than turning off it", () => {
    const graph = buildSyntheticGraph(gridSpec(10, 3, 100));
    const found = findStraightCandidates(graph, ["n0_1"], pt(0, 100), opts);
    const along = found.find((c) => c.distanceMeters >= 736);
    expect(along).toBeDefined();
    // A straight line across the grid stays on row 1: no sharp turns.
    expect(along!.turnCount).toBe(0);
  });

  it("rejects a route that is not actually straight (an L-shape)", () => {
    const lShape: NetworkSpec = {
      nodes: {
        a: pt(0, 0),
        b: pt(450, 0),
        c: pt(450, 450),
      },
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
      ],
    };
    const graph = buildSyntheticGraph(lShape);
    const found = findStraightCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts);
    // ~900 m of road exists but the only ~800 m path bends 90° — not straight.
    expect(found).toHaveLength(0);
  });

  it("rejects a straight that crosses too many roads", () => {
    // An 880 m footpath with residential roads cutting across it at 3 points.
    const nodes: Record<string, ReturnType<typeof pt>> = {};
    const edges: NetworkSpec["edges"] = [];
    for (let i = 0; i <= 8; i++) nodes[`p${i}`] = pt(i * 110, 0);
    for (let i = 0; i < 8; i++) edges.push({ from: `p${i}`, to: `p${i + 1}`, wayKind: "path" });
    for (const i of [2, 4, 6]) {
      nodes[`n${i}`] = pt(i * 110, 100);
      nodes[`s${i}`] = pt(i * 110, -100);
      edges.push({ from: `p${i}`, to: `n${i}`, wayKind: "residential" });
      edges.push({ from: `p${i}`, to: `s${i}`, wayKind: "residential" });
    }
    const graph = buildSyntheticGraph({ nodes, edges });
    const found = findStraightCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts);
    expect(found).toHaveLength(0);
  });

  it("keeps a straight that crosses roads within the limit and flags them", () => {
    const nodes: Record<string, ReturnType<typeof pt>> = {};
    const edges: NetworkSpec["edges"] = [];
    for (let i = 0; i <= 8; i++) nodes[`p${i}`] = pt(i * 110, 0);
    for (let i = 0; i < 8; i++) edges.push({ from: `p${i}`, to: `p${i + 1}`, wayKind: "path" });
    for (const i of [3, 5]) {
      nodes[`n${i}`] = pt(i * 110, 100);
      nodes[`s${i}`] = pt(i * 110, -100);
      edges.push({ from: `p${i}`, to: `n${i}`, wayKind: "residential" });
      edges.push({ from: `p${i}`, to: `s${i}`, wayKind: "residential" });
    }
    const graph = buildSyntheticGraph({ nodes, edges });
    const found = findStraightCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found[0]!.roadCrossingCount).toBe(2);
    expect(found[0]!.trafficFree).toBe(false);
  });

  it("returns nothing for an empty graph", () => {
    const graph = buildSyntheticGraph({ nodes: {}, edges: [] });
    expect(findStraightCandidates(graph, [], pt(0, 0), opts)).toHaveLength(0);
  });
});
