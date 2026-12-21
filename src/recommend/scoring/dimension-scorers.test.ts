import { describe, expect, it } from "vitest";
import {
  makeCandidate,
  makeElevation,
  makeSpatial,
} from "@test/fixtures/candidates";
import { INTERVALS_PROFILE } from "./profiles";
import { DIMENSION_SCORERS, scoreConfidence, type ScoreContext } from "./dimension-scorers";

function ctx(
  candidateOver: Parameters<typeof makeCandidate>[0] = {},
  spatialOver: Parameters<typeof makeSpatial>[0] = {},
): ScoreContext {
  const spatial = makeSpatial(spatialOver);
  return {
    candidate: makeCandidate(candidateOver),
    spatial,
    requirement: spatial.primarySegment!,
    profile: INTERVALS_PROFILE,
  };
}

const sub = (
  key: keyof typeof DIMENSION_SCORERS,
  c: Parameters<typeof makeCandidate>[0] = {},
  s: Parameters<typeof makeSpatial>[0] = {},
) => DIMENSION_SCORERS[key](ctx(c, s)).subScore;

describe("execution", () => {
  it("full for a direct exact run, low for a partial lap", () => {
    expect(sub("execution")).toBe(1); // makeCandidate = direct/exact
    expect(
      sub("execution", {
        execution: {
          ...makeCandidate().execution,
          best: { ...makeCandidate().execution.best, kind: "partial_lap", quality: "too-long" },
        },
      }),
    ).toBeLessThan(0.1);
  });
});

describe("length_fit", () => {
  it("is 1 within tolerance and decays for a half-length route", () => {
    expect(sub("length_fit", { distanceMeters: 820 })).toBe(1);
    expect(sub("length_fit", { distanceMeters: 400 })).toBeLessThan(0.6);
    expect(sub("length_fit", { distanceMeters: 400 })).toBeGreaterThan(0.2);
  });
});

describe("flatness", () => {
  it("full when under budget, low when well over, neutral when unknown", () => {
    expect(sub("flatness", { elevation: makeElevation(1.0) })).toBe(1);
    expect(sub("flatness", { elevation: makeElevation(6.5) })).toBeLessThan(0.3);
    expect(sub("flatness", {})).toBe(0.5); // no elevation
  });
});

describe("simplicity", () => {
  it("is 1 − complexity.score", () => {
    const c = makeCandidate();
    expect(sub("simplicity", { complexity: { ...c.complexity, score: 0.4 } })).toBe(0.6);
  });
});

describe("interruptions", () => {
  it("rewards a long clean stretch, punishes road crossings", () => {
    expect(
      sub("interruptions", {
        distanceMeters: 800,
        interruption: {
          interruptionCount: 0,
          longestUninterruptedMeters: 800,
          meanUninterruptedMeters: 800,
          longestUninterruptedFraction: 1,
        },
      }),
    ).toBe(1);
    expect(
      sub("interruptions", {
        distanceMeters: 800,
        roadCrossingCount: 2,
        interruption: {
          interruptionCount: 2,
          longestUninterruptedMeters: 300,
          meanUninterruptedMeters: 260,
          longestUninterruptedFraction: 0.37,
        },
      }),
    ).toBeLessThan(0.1);
  });
});

describe("rep_shape", () => {
  const rs = INTERVALS_PROFILE.params.repShape;

  it("a full-length straight (direct) scores high; a shuttled straight scores low", () => {
    expect(sub("rep_shape")).toBe(rs.straightDirect); // makeCandidate = straight / direct
    const shuttled = sub("rep_shape", {
      execution: {
        ...makeCandidate().execution,
        best: { ...makeCandidate().execution.best, kind: "out_and_back" },
      },
    });
    expect(shuttled).toBe(rs.shuttledStraight);
  });

  it("an out-and-back route is the worst shape, whatever the execution", () => {
    expect(sub("rep_shape", { type: "out_and_back" })).toBe(rs.outAndBackRoute);
  });

  it("a roomy loop beats a full straight; a tight loop is demoted below one", () => {
    const roomy = sub("rep_shape", { type: "loop", distanceMeters: 600 });
    const tight = sub("rep_shape", { type: "loop", distanceMeters: 180 });
    expect(roomy).toBe(1);
    expect(roomy).toBeGreaterThan(rs.straightDirect);
    expect(tight).toBeLessThan(rs.straightDirect);
    expect(tight).toBeGreaterThanOrEqual(rs.loopFloor);
  });
});

describe("traffic", () => {
  it("full when traffic-free, lower alongside a medium road", () => {
    expect(sub("traffic")).toBe(1);
    expect(
      sub("traffic", {
        trafficFree: false,
        osm: { surfaces: ["paved"], traffic: ["medium"], runnability: ["ok"], wayNames: [] },
      }),
    ).toBeLessThan(0.8);
  });
});

describe("green_context", () => {
  it("neutral with no park, higher in a park, floored for a cemetery", () => {
    expect(sub("green_context")).toBe(INTERVALS_PROFILE.params.greenNeutral);
    expect(
      sub("green_context", { greenSpace: { id: "g", kind: "park", coverage: 1 } }),
    ).toBe(1);
    const cem = sub("green_context", {
      greenSpace: { id: "g", kind: "cemetery", coverage: 1 },
    });
    expect(cem).toBeGreaterThanOrEqual(INTERVALS_PROFILE.params.greenDiscouragedFloor);
    expect(cem).toBeLessThan(0.6);
  });
});

describe("proximity", () => {
  it("decays gently — still > 0.4 at 1.5 km", () => {
    expect(sub("proximity", { distanceFromAnchorMeters: 0 })).toBe(1);
    expect(sub("proximity", { distanceFromAnchorMeters: 1500 })).toBeGreaterThan(0.4);
    expect(sub("proximity", { distanceFromAnchorMeters: 1500 })).toBeLessThan(0.6);
  });
});

describe("recovery", () => {
  it("full for a loop; scales with headroom for an open route", () => {
    const spatial = { recovery: { source: "distance" as const, approxDistanceMeters: 200, distanceIsEstimate: false, effort: "jog" as const, needsContinuousSpaceMeters: 200 } };
    expect(sub("recovery", { type: "loop" }, spatial)).toBe(1);
    expect(sub("recovery", { type: "straight", recoveryHeadroomMeters: 0 }, spatial)).toBe(
      INTERVALS_PROFILE.params.recoveryFloor,
    );
    expect(
      sub("recovery", { type: "straight", recoveryHeadroomMeters: 200 }, spatial),
    ).toBe(1);
  });

  it("is 1 when the workout has no recovery", () => {
    expect(sub("recovery")).toBe(1);
  });
});

describe("scoreConfidence", () => {
  it("is 1 with full data, lower with unknowns", () => {
    expect(
      scoreConfidence(
        ctx({
          elevation: makeElevation(1, 1, "modelled"),
          osm: { surfaces: ["paved"], traffic: ["low"], runnability: ["good"], wayNames: [] },
        }),
      ).confidence,
    ).toBe(1);
    const low = scoreConfidence(ctx({})).confidence; // unknown surface+traffic, no elevation
    expect(low).toBeLessThan(0.7);
  });
});
