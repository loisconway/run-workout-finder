import type { BBox, Path } from "./geo";

/**
 * Open green space — a park, rec ground, common, cemetery, wood — reconstructed
 * from OSM area features. Candidate search uses these to keep interval loops
 * *inside* a park rather than spilling onto surrounding streets.
 */
export type GreenSpaceKind =
  | "park"
  | "recreation_ground"
  | "common"
  | "nature_reserve"
  | "cemetery"
  | "woodland"
  | "grassland"
  | "green"; // generic / unclassified open space

export interface GreenSpace {
  /** e.g. `osm:way:123`, `osm:relation:456`. */
  id: string;
  name?: string;
  kind: GreenSpaceKind;
  /**
   * Outer boundary ring(s) — an open polyline per ring, not repeating the first
   * point. Multipolygons contribute several. Holes are not modelled yet.
   */
  rings: Path[];
  /** Precomputed for fast point-in-space rejection. */
  bbox: BBox;
  /** Total outer-ring area, square metres (approx). */
  areaSqM: number;
}

/** The green space a route mostly lies within, attached to a `RouteCandidate`. */
export interface RouteGreenSpace {
  id: string;
  name?: string;
  kind: GreenSpaceKind;
  /** Fraction of the route's length that falls inside this space, 0–1. */
  coverage: number;
}
