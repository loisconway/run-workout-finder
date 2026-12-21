import { describe, expect, it } from "vitest";
import type { LatLng } from "./geo";
import type { SessionSection } from "./session";
import { sessionTotals, stitchPaths } from "./session";

const p = (lat: number, lng: number): LatLng => ({ lat, lng });

function section(over: Partial<SessionSection>): SessionSection {
  return {
    kind: "work",
    sequence: 0,
    label: "",
    geometry: [],
    distanceMeters: 0,
    estimatedDurationSeconds: 0,
    distanceIsEstimate: false,
    retracesPreviousGeometry: false,
    ...over,
  };
}

describe("stitchPaths", () => {
  it("drops a repeated shared vertex at the join", () => {
    const a = [p(0, 0), p(0, 0.001)];
    const b = [p(0, 0.001), p(0, 0.002)];
    expect(stitchPaths([a, b])).toHaveLength(3);
  });

  it("keeps genuinely distinct endpoints", () => {
    const a = [p(0, 0), p(0, 0.001)];
    const b = [p(1, 1), p(1, 1.001)];
    expect(stitchPaths([a, b])).toHaveLength(4);
  });

  it("ignores empty paths", () => {
    expect(stitchPaths([[], [p(0, 0)], []])).toEqual([p(0, 0)]);
  });
});

describe("sessionTotals", () => {
  it("sums distance + duration and excludes a static (0 m) section from moving distance", () => {
    const t = sessionTotals([
      section({ kind: "work", distanceMeters: 800, estimatedDurationSeconds: 200 }),
      section({ kind: "recovery", distanceMeters: 0, estimatedDurationSeconds: 60 }),
      section({ kind: "work", distanceMeters: 800, estimatedDurationSeconds: 200 }),
    ]);
    expect(t.distanceMeters).toBe(1600);
    expect(t.movingDistanceMeters).toBe(1600);
    expect(t.estimatedDurationSeconds).toBe(460);
    expect(t.distanceHasEstimates).toBe(false);
  });

  it("flags pace-derived distances", () => {
    const t = sessionTotals([
      section({ distanceMeters: 235, estimatedDurationSeconds: 60, distanceIsEstimate: true }),
    ]);
    expect(t.distanceHasEstimates).toBe(true);
  });
});
