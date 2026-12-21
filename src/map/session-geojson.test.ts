import { describe, expect, it } from "vitest";
import type { SessionPlan, SessionSection } from "@/core";
import { pathBBox, sessionFeatureCollection } from "./session-geojson";

const pt = (lat: number, lng: number) => ({ lat, lng });

function section(over: Partial<SessionSection>): SessionSection {
  return {
    kind: "work",
    sequence: 0,
    label: "",
    geometry: [pt(0, 0), pt(0, 0.001)],
    distanceMeters: 100,
    estimatedDurationSeconds: 30,
    distanceIsEstimate: false,
    retracesPreviousGeometry: false,
    ...over,
  };
}

describe("sessionFeatureCollection", () => {
  it("emits one LineString per drawable section, tagged with kind + retrace", () => {
    const plan = {
      sections: [
        section({ kind: "warmup", sequence: 0 }),
        section({ kind: "work", sequence: 1, retracesPreviousGeometry: false }),
        section({ kind: "recovery", sequence: 2, retracesPreviousGeometry: true }),
        section({ kind: "work", sequence: 3, geometry: [pt(0, 0)] }), // 1 point → dropped
      ],
    } as unknown as SessionPlan;

    const fc = sessionFeatureCollection(plan);
    expect(fc.features).toHaveLength(3);
    expect(fc.features.map((f) => f.properties["kind"])).toEqual(["warmup", "work", "recovery"]);
    expect(fc.features[2]!.properties["retraces"]).toBe(true);
    expect(fc.features[0]!.geometry.coordinates[0]).toEqual([0, 0]); // [lng, lat]
  });
});

describe("pathBBox", () => {
  it("bounds a polyline; null for empty", () => {
    expect(pathBBox([])).toBeNull();
    expect(pathBBox([pt(51.5, -0.2), pt(51.6, -0.1), pt(51.4, -0.15)])).toEqual({
      south: 51.4,
      north: 51.6,
      west: -0.2,
      east: -0.1,
    });
  });
});
