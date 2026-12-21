import { describe, expect, it } from "vitest";
import type { SegmentRequirement } from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";
import {
  buildSyntheticGraph,
  gridSpec,
  pt,
  straightSpec,
} from "@test/fixtures/synthetic";
import { loadDevNetwork, DEV_LOCATION, HAS_DEV_FIXTURE } from "@test/fixtures/real/load";
import { findCandidates, findCandidatesDetailed } from "./find-candidates";

const requirement: SegmentRequirement = {
  targetLengthMeters: 800,
  lengthIsEstimate: false,
  toleranceMeters: 64,
  repetitions: 5,
  acceptableTypes: ["straight", "out_and_back", "loop", "repeated_circuit"],
  maxAvgGradePercent: 2,
  minSurface: "loose",
  maxTraffic: "low",
  prioritiseRepeatability: true,
};

describe("findCandidates — synthetic", () => {
  it("produces straight, out-and-back and loop candidates from a grid", () => {
    const graph = buildSyntheticGraph(gridSpec(8, 8, 200));
    const { candidates, diagnostics } = findCandidatesDetailed({
      graph,
      requirement,
      anchor: pt(700, 700),
    });

    const types = new Set(candidates.map((c) => c.type));
    expect(types.has("straight")).toBe(true);
    expect(types.has("out_and_back")).toBe(true);
    expect(types.has("loop")).toBe(true);
    expect(diagnostics.seedCount).toBeGreaterThan(0);

    for (const c of candidates) {
      // Generation is a broad band, not ±tolerance.
      expect(c.distanceMeters).toBeGreaterThanOrEqual(200);
      expect(c.distanceMeters).toBeLessThanOrEqual(800 * 1.45);
      expect(c.path.length).toBeGreaterThanOrEqual(2);
      expect(c.sourceEdgeIds.length).toBeGreaterThan(0);
      expect(c.execution.targetPerRepMeters).toBe(800);
      expect(c.execution.strategies.length).toBeGreaterThanOrEqual(1);
      expect(c.interruption.longestUninterruptedMeters).toBeGreaterThan(0);
    }
  });

  it("includes both a direct 1-unit execution and a multi-lap one", () => {
    const graph = buildSyntheticGraph(gridSpec(10, 10, 200));
    const { candidates } = findCandidatesDetailed({
      graph,
      requirement,
      anchor: pt(900, 900),
    });
    expect(candidates.some((c) => c.execution.best.kind === "direct")).toBe(true);
    expect(
      candidates.some(
        (c) =>
          c.execution.best.kind === "multi_lap" && c.execution.best.unitRepeats >= 2,
      ),
    ).toBe(true);
  });

  it("honours the limit", () => {
    const graph = buildSyntheticGraph(gridSpec(10, 10, 200));
    const candidates = findCandidates({
      graph,
      requirement,
      anchor: pt(900, 900),
      limit: 5,
    });
    expect(candidates.length).toBeLessThanOrEqual(5);
  });

  it("returns [] for an impossible search (target far larger than the network)", () => {
    const graph = buildSyntheticGraph(gridSpec(4, 4, 100));
    const candidates = findCandidates({
      graph,
      requirement: { ...requirement, targetLengthMeters: 8000, toleranceMeters: 200 },
      anchor: pt(0, 0),
    });
    expect(candidates).toHaveLength(0);
  });

  it("returns [] for an empty network", () => {
    const graph = buildSyntheticGraph({ nodes: {}, edges: [] });
    expect(findCandidates({ graph, requirement, anchor: pt(0, 0) })).toHaveLength(0);
  });

  it("returns [] for a network with a single tiny edge", () => {
    const graph = buildSyntheticGraph(straightSpec(1, 40));
    expect(findCandidates({ graph, requirement, anchor: pt(0, 0) })).toHaveLength(0);
  });

  it("is deterministic", () => {
    const graph = buildSyntheticGraph(gridSpec(8, 8, 200));
    const a = findCandidates({ graph, requirement, anchor: pt(700, 700) });
    const b = findCandidates({ graph, requirement, anchor: pt(700, 700) });
    expect(a.map((c) => c.id)).toEqual(b.map((c) => c.id));
  });
});

describe.skipIf(!HAS_DEV_FIXTURE)("findCandidates — real neighbourhood fixture", () => {
  const graph = buildGraph(loadDevNetwork());
  const anchor = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };

  const run = findCandidatesDetailed({ graph, requirement, anchor, limit: 40 });

  it("loads a non-trivial real network with green spaces", () => {
    expect(graph.nodes.size).toBeGreaterThan(2000);
    expect(graph.edges.size).toBeGreaterThan(2000);
    expect(graph.greenSpaces.length).toBeGreaterThan(10);
  });

  it("finds usable 800 m candidates in real geography", () => {
    expect(run.candidates.length).toBeGreaterThan(5);
    expect(run.diagnostics.raw.straight).toBeGreaterThan(0);

    const types = new Set(run.candidates.map((c) => c.type));
    expect(types.size).toBeGreaterThanOrEqual(2);

    for (const c of run.candidates) {
      // Broad generation band, not ±tolerance.
      expect(c.distanceMeters).toBeGreaterThanOrEqual(200);
      expect(c.distanceMeters).toBeLessThanOrEqual(1100);
      expect(c.path.length).toBeGreaterThanOrEqual(2);
      // Nothing legally inaccessible ever reaches a candidate.
      for (const eid of c.edgeIds) {
        const edge = graph.edges.get(eid)!;
        expect(edge.runnability).not.toBe("disallowed");
        expect(edge.access).not.toBe("no");
      }
    }
  });

  it("compares execution strategies: direct and multi-unit both present", () => {
    const qualities = new Set(run.candidates.map((c) => c.execution.best.quality));
    expect(qualities.has("exact")).toBe(true);
    // The ½- and ¾-target probes should yield a multi-unit execution.
    expect(
      run.candidates.some((c) => c.execution.best.unitRepeats >= 2),
    ).toBe(true);
    // Every candidate has an interruption profile.
    expect(
      run.candidates.every(
        (c) => c.interruption.longestUninterruptedMeters <= Math.round(c.distanceMeters) + 1,
      ),
    ).toBe(true);
  });

  it("finds candidates that stay inside a park near the anchor", () => {
    const inPark = run.candidates.filter(
      (c) => c.greenSpace && c.greenSpace.coverage >= 0.9,
    );
    expect(inPark.length).toBeGreaterThan(0);
  });

  it("is deterministic on real data", () => {
    const again = findCandidates({ graph, requirement, anchor, limit: 40 });
    expect(again.map((c) => c.id)).toEqual(run.candidates.map((c) => c.id));
  });
});
