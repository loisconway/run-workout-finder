import type { BBox, LatLng, Path } from "./geo";
import type { GreenSpace } from "./green";

/**
 * The *normalised geographic network* — our own representation of the runnable
 * ground near a location, derived from OSM but independent of it. Nothing above
 * the geo/ layer should ever see a raw OSM tag.
 */

/**
 * Coarse physical class of the underlying way, kept so candidate search can
 * tell "a path meets another path" (benign, e.g. inside a park) from "a road
 * crosses the running line" (an interruption). Derived from OSM `highway`.
 * `unknown` is never treated as a road.
 */
export type WayKind =
  | "path" // footway / path / pedestrian / cycleway / track — no through motor traffic
  | "residential" // residential / living_street / service / unclassified / mapped sidewalk
  | "through-road" // tertiary and above — a road you would have to cross
  | "unknown";

/** How suitable a way is for running, from what the data tells us. */
export type Runnability =
  | "good" // dedicated path, quiet residential, park track
  | "ok" // usable but not ideal (busier street with footway)
  | "poor" // runnable but unpleasant/unsafe-ish
  | "disallowed"; // explicit foot=no / access=private / motorway

/**
 * Surface quality. `unknown` is a first-class value and must NOT be treated as
 * bad — most of the world's paths simply have no `surface` tag.
 */
export type SurfaceQuality = "paved" | "firm-unpaved" | "loose" | "unknown";

/** Approximate exposure to motor traffic. `unknown` again means unknown. */
export type TrafficExposure = "none" | "low" | "medium" | "high" | "unknown";

/**
 * Access as known from explicit tags. `allowed` and `unknown` are both fine to
 * route on; `no` means we have positive evidence pedestrians are excluded and
 * we must never recommend it.
 */
export type PedestrianAccess = "allowed" | "unknown" | "no";

export interface NetworkNode {
  /** Stable id, derived from the source (e.g. `osm:node:123`). */
  id: string;
  at: LatLng;
}

export interface NetworkEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  /** Full geometry including intermediate shape points, from → to. */
  geometry: Path;
  lengthMeters: number;
  /** Whether the underlying way is one-directional for running (rare; mostly false). */
  oneway: boolean;

  // --- classification (already normalised from source tags) ---
  runnability: Runnability;
  wayKind: WayKind;
  surface: SurfaceQuality;
  traffic: TrafficExposure;
  access: PedestrianAccess;
  /** Street lighting, when known. */
  lit?: boolean;
  /** True where the edge represents a road crossing (penalises repeatability). */
  isCrossing: boolean;
  /** Human-facing name of the underlying way, if any. */
  name?: string;
  /** Id of the green space this edge lies within, if any (`GreenSpace.id`). */
  greenSpaceId?: string;
}

export interface RunNetwork {
  /** The area this network was built for. */
  bbox: BBox;
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  /** Parks / rec grounds / commons / cemeteries / woods in the area. */
  greenSpaces: GreenSpace[];
  /** Provenance. */
  source: string; // e.g. "overpass:overpass-api.de"
  attribution: string; // always includes OSM attribution
  /** When the underlying data was fetched (epoch ms). */
  fetchedAt: number;
}
