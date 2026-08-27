import { describe, expect, it } from "vitest";
import { makeCandidate, makeElevation, makeSpatial } from "@test/fixtures/candidates";
import { scoreCandidate } from "./score-candidate";
import { INTERVALS_PROFILE, TEMPO_PROFILE } from "./profiles";

describe("scoreCandidate", () => {
  it("returns a full inspectable breakdown, one entry per profile dimension", () => {
    const s = scoreCandidate(makeCandidate({ elevation: makeElevation(1) }), makeSpatial(), "intervals");
    expect(s.profile).toBe("intervals");
    expect(s.dimensions.map((d) => d.key)).toEqual(Object.keys(INTERVALS_PROFILE.weights));
    for (const d of s.dimensions) {
      expect(d.subScore).toBeGreaterThanOrEqual(0);
      expect(d.subScore).toBeLessThanOrEqual(1);
      expect(d.weightedPoints).toBeCloseTo(d.subScore * d.weight, 5);
      expect(d.detail.length).toBeGreaterThan(0);
    }
  });

  it("total is 0–100 and equals quality when confidence is full", () => {
    const s = scoreCandidate(
      makeCandidate({
        elevation: makeElevation(1, 1, "modelled"),
        osm: { surfaces: ["paved"], traffic: ["low"], runnability: ["good"], wayNames: [] },
      }),
      makeSpatial(),
      "intervals",
    );
    expect(s.confidence).toBe(1);
    expect(s.total).toBeCloseTo(s.quality, 1);
    expect(s.total).toBeGreaterThan(0);
    expect(s.total).toBeLessThanOrEqual(100);
  });

  it("low confidence shrinks the total but not by much (data ≠ badness)", () => {
    const good = makeCandidate({
      elevation: makeElevation(1, 1, "modelled"),
      osm: { surfaces: ["paved"], traffic: ["low"], runnability: ["good"], wayNames: [] },
    });
    const sameButNoData = makeCandidate({}); // unknown surface/traffic, no elevation
    const a = scoreCandidate(good, makeSpatial(), "intervals");
    const b = scoreCandidate(sameButNoData, makeSpatial(), "intervals");
    expect(b.confidence).toBeLessThan(a.confidence);
    // shrink is bounded by lowConfidencePenalty (0.12) — never more than ~12%.
    expect(b.total / b.quality).toBeGreaterThan(1 - INTERVALS_PROFILE.lowConfidencePenalty - 0.001);
  });

  it("a clean flat traffic-free straight outscores a steep interrupted one", () => {
    const clean = makeCandidate({
      distanceMeters: 800,
      elevation: makeElevation(0.8),
      complexity: { ...makeCandidate().complexity, score: 0.05 },
    });
    const bad = makeCandidate({
      distanceMeters: 800,
      elevation: makeElevation(7),
      trafficFree: false,
      roadCrossingCount: 2,
      complexity: { ...makeCandidate().complexity, score: 0.6 },
      interruption: {
        interruptionCount: 3,
        longestUninterruptedMeters: 200,
        meanUninterruptedMeters: 200,
        longestUninterruptedFraction: 0.25,
      },
      osm: { surfaces: ["paved"], traffic: ["medium"], runnability: ["ok"], wayNames: [] },
    });
    expect(scoreCandidate(clean, makeSpatial(), "intervals").total).toBeGreaterThan(
      scoreCandidate(bad, makeSpatial(), "intervals").total + 15,
    );
  });

  it("profiles are configurable — tempo weights interruptions above execution", () => {
    expect(TEMPO_PROFILE.weights.interruptions).toBeGreaterThan(TEMPO_PROFILE.weights.execution);
    expect(TEMPO_PROFILE.weights.recovery).toBe(0);
    const s = scoreCandidate(makeCandidate({ elevation: makeElevation(2) }), makeSpatial(), "tempo");
    expect(s.profile).toBe("tempo");
    expect(s.dimensions.find((d) => d.key === "recovery")!.weight).toBe(0);
  });

  it("throws for an unknown profile", () => {
    expect(() => scoreCandidate(makeCandidate(), makeSpatial(), "nope")).toThrow();
  });
});
