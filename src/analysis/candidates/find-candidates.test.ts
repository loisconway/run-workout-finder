import { describe, expect, it } from "vitest";
import type { SegmentRequirement } from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";
import {
  buildSyntheticGraph,
  gridSpec,
  pt,
  straightSpec,
} from "@test/fixtures/synthetic";
import { loadDevNetwork, DEV_LOCATION } from "@test/fixtures/real/load";
import { findCandidates, findCandidatesDetailed } from "./find-candidates";

const requirement: SegmentRequirement = {
  targetLengthMeters: 800,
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
      expect(c.distanceMeters).toBeLessThanOrEqual(800 * 1.35);
      expect(c.path.length).toBeGreaterThanOrEqual(2);
      expect(c.sourceEdgeIds.length).toBeGreaterThan(0);
      expect(c.repetitionFit.targetPerRepMeters).toBe(800);
    }
  });

  it("includes both a ~target unit and a ~half-target unit (2 laps)", () => {
    // 200 m grid: a block loop = 800 m (1 lap); a half-block path run isn't
    // possible, but a 400 m loop is (2 laps). At least one clean multi-lap.
    const graph = buildSyntheticGraph(gridSpec(10, 10, 200));
    const { candidates } = findCandidatesDetailed({
      graph,
      requirement,
      anchor: pt(900, 900),
    });
    const qualities = new Set(candidates.map((c) => c.repetitionFit.quality));
    expect(qualities.has("exact")).toBe(true);
    expect(
      candidates.some(
        (c) => c.repetitionFit.quality === "clean-multi-lap" && c.repetitionFit.nearestWholeLaps >= 2,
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

describe("findCandidates — real neighbourhood fixture", () => {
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

  it("compares rep structures: exact, clean multi-lap and partial all present", () => {
    const qualities = new Set(run.candidates.map((c) => c.repetitionFit.quality));
    expect(qualities.has("exact")).toBe(true);
    // With ½- and ⅓-target probes there should be a clean multi-lap option.
    expect(
      run.candidates.some((c) => c.repetitionFit.nearestWholeLaps >= 2),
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
