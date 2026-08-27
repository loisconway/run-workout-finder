import { describe, expect, it } from "vitest";
import {
  buildSyntheticGraph,
  culDeSacSpec,
  pt,
  straightSpec,
  type NetworkSpec,
} from "@test/fixtures/synthetic";
import { outAndBackOpts } from "@test/fixtures/candidates";
import { findOutAndBackCandidates } from "./out-and-back";

const opts = outAndBackOpts(800, 64);

describe("findOutAndBackCandidates", () => {
  it("builds an ~800 m there-and-back from a ~400 m outbound leg", () => {
    const graph = buildSyntheticGraph(culDeSacSpec(6, 100));
    const found = findOutAndBackCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts);

    expect(found.length).toBeGreaterThanOrEqual(1);
    const c = found[0]!;
    expect(c.type).toBe("out_and_back");
    expect(c.distanceMeters).toBeGreaterThanOrEqual(736);
    expect(c.distanceMeters).toBeLessThanOrEqual(864);
    // Out then back along the same line: exactly one 180° turnaround.
    expect(c.turnCount).toBe(1);
    // First and last point coincide (returned to the start).
    expect(c.startPoint.lat).toBeCloseTo(c.endPoint.lat, 6);
    expect(c.startPoint.lng).toBeCloseTo(c.endPoint.lng, 6);
    // Edge list is the outbound legs followed by their reverses.
    expect(c.edgeIds).toHaveLength(8);
  });

  it("will not build an out-and-back over a one-way way", () => {
    const oneWay: NetworkSpec = {
      nodes: { a: pt(0, 0), b: pt(200, 0), c: pt(400, 0), d: pt(600, 0) },
      edges: [
        { from: "a", to: "b", oneway: true },
        { from: "b", to: "c", oneway: true },
        { from: "c", to: "d", oneway: true },
      ],
    };
    const graph = buildSyntheticGraph(oneWay);
    expect(
      findOutAndBackCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts),
    ).toHaveLength(0);
  });

  it("returns nothing when the network is too short to reach half the target", () => {
    const graph = buildSyntheticGraph(straightSpec(2, 100)); // 200 m total
    expect(
      findOutAndBackCandidates(graph, [...graph.nodes.keys()], pt(0, 0), opts),
    ).toHaveLength(0);
  });
});
