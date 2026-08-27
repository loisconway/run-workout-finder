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

/**
 * Pedestrian access as known from the area feature's own tags. `restricted`
 * means positive evidence it is private / members-only / no public foot access
 * — those spaces are dropped before candidate search sees them.
 */
export type GreenSpaceAccess = "public" | "restricted" | "unknown";

export interface GreenSpace {
  /** e.g. `osm:way:123`, `osm:relation:456`. */
  id: string;
  name?: string;
  kind: GreenSpaceKind;
  access: GreenSpaceAccess;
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

/**
 * A qualitative hint about how good a green space *type* tends to be as an
 * interval venue — a contextual signal for the recommendation engine, NOT a
 * weight. Parks and rec grounds are usually open and runnable; woodland can be
 * narrow/rooty; cemeteries are runnable but a down-weight (etiquette, narrow
 * paths, gates).
 */
export function greenSpaceDesirability(
  kind: GreenSpaceKind,
): "preferred" | "neutral" | "discouraged" {
  switch (kind) {
    case "park":
    case "recreation_ground":
    case "common":
      return "preferred";
    case "nature_reserve":
    case "woodland":
    case "grassland":
    case "green":
      return "neutral";
    case "cemetery":
      return "discouraged";
  }
}
