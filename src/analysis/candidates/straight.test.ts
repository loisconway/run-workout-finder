import { describe, expect, it } from "vitest";
import {
  buildSyntheticGraph,
  gridSpec,
  pt,
  straightSpec,
  type NetworkSpec,
} from "@test/fixtures/synthetic";
import { findStraightCandidates } from "./straight";

const opts = { targetMeters: 800, toleranceMeters: 64 };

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
    const tight = findStraightCandidates(graph, [...graph.nodes.keys()], pt(0, 0), {
      targetMeters: 850,
      toleranceMeters: 20,
    });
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

  it("returns nothing for an empty graph", () => {
    const graph = buildSyntheticGraph({ nodes: {}, edges: [] });
    expect(findStraightCandidates(graph, [], pt(0, 0), opts)).toHaveLength(0);
  });
});
