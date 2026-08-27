import type { BBox } from "@/core";

/**
 * Builds the Overpass QL for "runnable ways in this box". Pure and fully
 * testable. We exclude motorways and non-physical ways up front so the
 * normaliser has less to reject.
 */

const EXCLUDED_HIGHWAY_RE =
  "motorway|motorway_link|trunk|trunk_link|construction|proposed|raceway|bus_guideway|escape";

export function buildRunnableWaysQuery(bbox: BBox, timeoutSeconds: number): string {
  const box = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  // `out geom` gives us both the node-id list (for connectivity) and the
  // coordinate list (for geometry) in one pass.
  return [
    `[out:json][timeout:${timeoutSeconds}];`,
    `way["highway"]`,
    `  ["highway"!~"${EXCLUDED_HIGHWAY_RE}"]`,
    `  ["area"!~"yes"]`,
    `  (${box});`,
    `out geom;`,
  ].join("\n");
}
