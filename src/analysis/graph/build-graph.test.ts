import { describe, expect, it } from "vitest";
import type { RunNetwork } from "@/core";
import { buildGraph } from "./build-graph";

function net(): RunNetwork {
  return {
    bbox: { south: 0, west: 0, north: 1, east: 1 },
    greenSpaces: [],
    source: "test",
    attribution: "© OpenStreetMap contributors",
    fetchedAt: 0,
    nodes: [
      { id: "a", at: { lat: 0, lng: 0 } },
      { id: "b", at: { lat: 0, lng: 0.01 } },
      { id: "c", at: { lat: 0.01, lng: 0.01 } },
    ],
    edges: [
      {
        id: "e1",
        fromNodeId: "a",
        toNodeId: "b",
        geometry: [
          { lat: 0, lng: 0 },
          { lat: 0, lng: 0.01 },
        ],
        lengthMeters: 1113,
        oneway: false,
        runnability: "good",
        wayKind: "path",
        surface: "unknown",
        traffic: "low",
        access: "unknown",
        isCrossing: false,
      },
      {
        id: "e2",
        fromNodeId: "b",
        toNodeId: "c",
        geometry: [
          { lat: 0, lng: 0.01 },
          { lat: 0.01, lng: 0.01 },
        ],
        lengthMeters: 1113,
        oneway: true,
        runnability: "ok",
        wayKind: "residential",
        surface: "unknown",
        traffic: "low",
        access: "unknown",
        isCrossing: false,
      },
    ],
  };
}

describe("buildGraph", () => {
  it("creates forward + reverse edges for bidirectional ways", () => {
    const g = buildGraph(net());
    expect(g.edges.has("e1:+")).toBe(true);
    expect(g.edges.has("e1:-")).toBe(true);
    expect(g.edges.get("e1:+")!.reverseId).toBe("e1:-");
  });

  it("creates only a forward edge for oneway ways", () => {
    const g = buildGraph(net());
    expect(g.edges.has("e2:+")).toBe(true);
    expect(g.edges.has("e2:-")).toBe(false);
  });

  it("wires outgoing edges onto nodes", () => {
    const g = buildGraph(net());
    // node b has: e1:- (back to a) and e2:+ (on to c)
    expect(new Set(g.nodes.get("b")!.outEdgeIds)).toEqual(new Set(["e1:-", "e2:+"]));
  });

  it("computes node degree from distinct incident network edges", () => {
    const g = buildGraph(net());
    expect(g.nodes.get("a")!.degree).toBe(1);
    expect(g.nodes.get("b")!.degree).toBe(2);
  });

  it("sets bearings (reverse edge points the opposite way)", () => {
    const g = buildGraph(net());
    const fwd = g.edges.get("e1:+")!;
    const rev = g.edges.get("e1:-")!;
    expect(fwd.startBearing).toBeCloseTo(90, 0);
    expect(rev.startBearing).toBeCloseTo(270, 0);
  });
});
