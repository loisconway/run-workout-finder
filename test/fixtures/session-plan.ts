import type { SessionPlan } from "@/core";

/** A small but complete `SessionPlan` (2 × 400 m loop) around a public park. */
export function makeSessionPlan(overrides: Partial<SessionPlan> = {}): SessionPlan {
  const a = { lat: 51.5073, lng: -0.1657 };
  const b = { lat: 51.5078, lng: -0.1649 };
  const c = { lat: 51.5083, lng: -0.1657 };
  const loop = [a, b, c, a];
  return {
    workout: { source: "structured", steps: [] } as unknown as SessionPlan["workout"],
    start: a,
    end: a,
    endIsStart: true,
    venue: {
      candidateId: "cand-1",
      type: "loop",
      unitMeters: 400,
      repetitions: 2,
      execution: {
        kind: "direct",
        unitRepeats: 1,
        coveredMeters: 400,
        deviationMeters: 0,
        partialMeters: 0,
        quality: "clean",
        summary: "1 lap of the 400 m loop",
      } as unknown as NonNullable<SessionPlan["venue"]>["execution"],
      path: loop,
      greenSpaceName: "Hyde Park",
    },
    sections: [
      {
        kind: "work",
        sequence: 0,
        label: "Rep 1 of 2",
        geometry: loop,
        distanceMeters: 400,
        estimatedDurationSeconds: 90,
        distanceIsEstimate: false,
        retracesPreviousGeometry: false,
        effort: "hard",
        repIndex: 1,
      },
      {
        kind: "recovery",
        sequence: 1,
        label: "Recovery 1",
        geometry: [a],
        distanceMeters: 0,
        estimatedDurationSeconds: 60,
        distanceIsEstimate: false,
        retracesPreviousGeometry: true,
        effort: "walk",
        repIndex: 1,
      },
      {
        kind: "work",
        sequence: 2,
        label: "Rep 2 of 2",
        geometry: loop,
        distanceMeters: 400,
        estimatedDurationSeconds: 90,
        distanceIsEstimate: false,
        retracesPreviousGeometry: true,
        effort: "hard",
        repIndex: 2,
      },
    ],
    totals: {
      distanceMeters: 800,
      movingDistanceMeters: 800,
      estimatedDurationSeconds: 240,
      distanceHasEstimates: false,
    },
    geometry: loop,
    attribution: "© OpenStreetMap contributors",
    ...overrides,
  };
}
