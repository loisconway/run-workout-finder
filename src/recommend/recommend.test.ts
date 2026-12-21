import { describe, expect, it } from "vitest";
import type { RouteCandidate } from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";
import { findCandidates } from "@/analysis/candidates";
import { profileFromGrid } from "@/analysis/elevation/grid";
import { parseWorkout } from "@/workout/parse-structured";
import { translateWorkout } from "./requirements";
import { recommend } from "./recommend";
import { makeCandidate, makeElevation, makeSpatial } from "@test/fixtures/candidates";
import {
  loadDevNetwork,
  loadDevElevationGrid,
  DEV_LOCATION,
  HAS_DEV_FIXTURE,
} from "@test/fixtures/real/load";

const ANCHOR = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };
const graph = buildGraph(loadDevNetwork());
const grid = loadDevElevationGrid();

function scenario(steps: unknown[], profile = "intervals") {
  const parsed = parseWorkout({ source: "structured", steps });
  if (!parsed.ok) throw new Error(parsed.error.message);
  const spatial = translateWorkout(parsed.value, { anchor: ANCHOR });
  const candidates = findCandidates({
    graph,
    requirement: spatial.primarySegment!,
    anchor: ANCHOR,
    limit: 60,
  }).map((c) => ({ ...c, elevation: profileFromGrid(c.path, grid) }));
  return { spatial, ranked: recommend(candidates, spatial, { profile }) };
}

const dist = (distanceMeters: number) => ({ mode: "distance" as const, distanceMeters });
const time = (durationSeconds: number) => ({ mode: "time" as const, durationSeconds });

describe("recommend — unit behaviour", () => {
  it("ranks by total, attaches a full breakdown and reasons", () => {
    const spatial = makeSpatial();
    const good = makeCandidate({ id: "good", elevation: makeElevation(0.8) });
    const steep = makeCandidate({
      id: "steep",
      elevation: makeElevation(7),
      trafficFree: false,
      roadCrossingCount: 2,
      complexity: { ...makeCandidate().complexity, score: 0.6 },
    });
    const out = recommend([steep, good], spatial, { profile: "intervals" });
    expect(out[0]!.candidate.id).toBe("good");
    expect(out[0]!.score.dimensions).toHaveLength(11);
    expect(out[0]!.score.total).toBeGreaterThan(out[1]!.score.total);
    expect(out[0]!.reasons.length).toBeGreaterThan(0);
  });

  it("returns [] with no primary segment", () => {
    expect(recommend([makeCandidate()], { ...makeSpatial(), primarySegment: undefined } as never)).toEqual([]);
  });

  it("is deterministic", () => {
    const c = [makeCandidate({ id: "a" }), makeCandidate({ id: "b", distanceMeters: 780 })];
    const a = recommend(c, makeSpatial()).map((r) => r.candidate.id);
    const b = recommend(c, makeSpatial()).map((r) => r.candidate.id);
    expect(a).toEqual(b);
  });
});

describe.skipIf(!HAS_DEV_FIXTURE)("recommend — real fixture, scenario A (5×800, 1 min rec, flat)", () => {
  const { ranked } = scenario([
    { kind: "interval", target: dist(800), repeat: 5, recovery: { target: time(60) } },
  ]);

  it("produces a ranked shortlist with breakdowns", () => {
    expect(ranked.length).toBeGreaterThan(10);
    expect(ranked[0]!.score.total).toBeGreaterThanOrEqual(ranked[9]!.score.total);
    for (const r of ranked.slice(0, 10)) {
      expect(r.score.dimensions.map((d) => d.key)).toEqual([
        "execution", "length_fit", "flatness", "simplicity", "interruptions",
        "rep_shape", "traffic", "surface", "green_context", "proximity", "recovery",
      ]);
      expect(r.score.total).toBeGreaterThan(0);
      expect(r.score.total).toBeLessThanOrEqual(100);
    }
  });

  it("the top candidates are flat, traffic-free and cleanly executable", () => {
    for (const r of ranked.slice(0, 5)) {
      expect(r.candidate.execution.best.quality).toMatch(/exact|clean-multi-lap/);
      expect(r.candidate.roadCrossingCount).toBe(0);
      expect(r.candidate.elevation!.gradient.avgAbsPercent).toBeLessThan(4);
    }
  });

  it("a steep candidate scores below an otherwise-similar flat one", () => {
    const flat = ranked.find((r) => r.candidate.elevation!.gradient.band === "flat");
    const steep = ranked.find((r) => r.candidate.elevation!.gradient.band === "steep");
    expect(flat).toBeDefined();
    expect(steep).toBeDefined();
    expect(flat!.score.dimensions.find((d) => d.key === "flatness")!.subScore).toBeGreaterThan(
      steep!.score.dimensions.find((d) => d.key === "flatness")!.subScore,
    );
  });

  it("cemetery routes are discouraged but not excluded", () => {
    const cem = ranked.filter((r) => r.candidate.greenSpace?.kind === "cemetery");
    expect(cem.length).toBeGreaterThan(0); // still present
    for (const r of cem) {
      expect(r.score.dimensions.find((d) => d.key === "green_context")!.subScore).toBeLessThan(0.5);
      expect(r.warnings.some((w) => /access|etiquette/i.test(w))).toBe(true);
    }
    expect(ranked[0]!.candidate.greenSpace?.kind).not.toBe("cemetery"); // not #1
  });

  it("green context alone does not lift a route above a cleaner one", () => {
    // Every top-5 route beats every park route that has a worse simplicity AND
    // worse flatness — green coverage can't compensate.
    const top = ranked[0]!;
    const worseParkRoutes = ranked.filter(
      (r) =>
        r.candidate.greenSpace &&
        r.candidate.greenSpace.coverage > top.candidate.greenSpace?.coverage! + 0.2 &&
        r.candidate.complexity.score > top.candidate.complexity.score + 0.15,
    );
    for (const r of worseParkRoutes) expect(r.score.total).toBeLessThan(top.score.total);
  });
});

describe.skipIf(!HAS_DEV_FIXTURE)("recommend — scenario E (20 min tempo) uses the tempo profile", () => {
  const { ranked } = scenario([{ kind: "tempo", target: time(1200), repeat: 1 }], "tempo");
  it("scores with the tempo profile (recovery weight 0)", () => {
    expect(ranked[0]!.score.profile).toBe("tempo");
    expect(ranked[0]!.score.dimensions.find((d) => d.key === "recovery")!.weight).toBe(0);
    expect(ranked.length).toBeGreaterThan(3);
  });
});
