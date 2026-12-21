import type { BBox, Path, SessionPlan } from "@/core";

/**
 * Pure GeoJSON shaping for the map layer — no MapLibre import, so it is unit
 * testable in a plain node environment.
 */

export interface LineFeature {
  type: "Feature";
  properties: Record<string, unknown>;
  geometry: { type: "LineString"; coordinates: [number, number][] };
}

export interface LineFeatureCollection {
  type: "FeatureCollection";
  features: LineFeature[];
}

export function lineFeature(path: Path, properties: Record<string, unknown>): LineFeature {
  return {
    type: "Feature",
    properties,
    geometry: { type: "LineString", coordinates: path.map((p) => [p.lng, p.lat]) },
  };
}

/** One LineString per drawable section, tagged with its kind + retrace flag. */
export function sessionFeatureCollection(plan: SessionPlan): LineFeatureCollection {
  return {
    type: "FeatureCollection",
    features: plan.sections
      .filter((s) => s.geometry.length >= 2)
      .map((s) =>
        lineFeature(s.geometry, {
          kind: s.kind,
          label: s.label,
          retraces: s.retracesPreviousGeometry,
          sequence: s.sequence,
        }),
      ),
  };
}

/** Axis-aligned bounds of a polyline, or `null` for an empty path. */
export function pathBBox(path: Path): BBox | null {
  if (path.length === 0) return null;
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const p of path) {
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lng < west) west = p.lng;
    if (p.lng > east) east = p.lng;
  }
  return { south, west, north, east };
}
