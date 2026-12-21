import { describe, expect, it } from "vitest";
import {
  type NetworkSpec,
  buildSyntheticGraph,
  gridSpec,
  pt,
  straightSpec,
} from "@test/fixtures/synthetic";
import { routeOnGraph, snapToNode } from "./shortest-path";

describe("routeOnGraph", () => {
  it("routes along a straight street, summing real edge lengths", () => {
    const graph = buildSyntheticGraph(straightSpec(4, 100)); // s0..s4 = 400 m
    const r = routeOnGraph(graph, "s0", "s4");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Math.round(r.value.distanceMeters)).toBe(400);
    expect(r.value.nodeIds).toEqual(["s0", "s1", "s2", "s3", "s4"]);
    expect(r.value.path.length).toBeGreaterThan(1);
  });

  it("picks the shorter of two paths on a grid", () => {
    const graph = buildSyntheticGraph(gridSpec(3, 3, 100));
    const r = routeOnGraph(graph, "n0_0", "n2_0");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Math.round(r.value.distanceMeters)).toBe(200);
  });

  it("returns not_found when the target is disconnected", () => {
    const spec = straightSpec(2, 100);
    spec.nodes["island"] = pt(0, 500);
    const r = routeOnGraph(buildSyntheticGraph(spec), "s0", "island");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("not_found");
  });

  it("avoids a disallowed edge, taking the longer runnable detour", () => {
    const spec: NetworkSpec = {
      nodes: { a: pt(0, 0), b: pt(100, 0), c: pt(0, 50), d: pt(100, 50) },
      edges: [
        { from: "a", to: "b", runnability: "disallowed", name: "blocked" },
        { from: "a", to: "c" },
        { from: "c", to: "d" },
        { from: "d", to: "b" },
      ],
    };
    const r = routeOnGraph(buildSyntheticGraph(spec), "a", "b");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.nodeIds).toEqual(["a", "c", "d", "b"]);
  });

  it("gives a zero-length route for identical endpoints", () => {
    const r = routeOnGraph(buildSyntheticGraph(straightSpec(2, 100)), "s1", "s1");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.distanceMeters).toBe(0);
  });
});

describe("snapToNode", () => {
  it("finds the nearest node", () => {
    const graph = buildSyntheticGraph(straightSpec(4, 100));
    const snap = snapToNode(graph, pt(210, 5));
    expect(snap?.nodeId).toBe("s2");
    expect(snap!.snapMeters).toBeLessThan(20);
  });
});
