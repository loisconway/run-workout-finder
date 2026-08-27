import type {
  PedestrianAccess,
  Runnability,
  SurfaceQuality,
  TrafficExposure,
  WayKind,
} from "@/core";

/**
 * Pure classification of raw OSM way tags into our normalised vocabulary.
 *
 * Guiding rules (see ARCHITECTURE.md §"Missing data"):
 *  - Absent tags map to `unknown`, never to a bad value.
 *  - Only *explicit* negative access (foot=no, access=private, …) yields `no`.
 *  - We never fabricate precision we don't have.
 */

export type OsmTags = Record<string, string>;

const PAVED = new Set([
  "paved",
  "asphalt",
  "concrete",
  "concrete:plates",
  "paving_stones",
  "chipseal",
  "sett",
]);
const FIRM_UNPAVED = new Set([
  "compacted",
  "fine_gravel",
  "gravel",
  "pebblestone",
  "unpaved",
]);
const LOOSE = new Set([
  "dirt",
  "earth",
  "ground",
  "grass",
  "mud",
  "sand",
  "woodchips",
]);

export function classifySurface(tags: OsmTags): SurfaceQuality {
  const s = tags["surface"];
  if (!s) return "unknown";
  if (PAVED.has(s)) return "paved";
  if (FIRM_UNPAVED.has(s)) return "firm-unpaved";
  if (LOOSE.has(s)) return "loose";
  return "unknown";
}

const NEGATIVE_ACCESS = new Set(["no", "private", "permit"]);
const POSITIVE_FOOT = new Set(["yes", "designated", "permissive", "official"]);

export function classifyAccess(tags: OsmTags): PedestrianAccess {
  const foot = tags["foot"];
  if (foot && POSITIVE_FOOT.has(foot)) return "allowed";
  if (foot && NEGATIVE_ACCESS.has(foot)) return "no";
  const access = tags["access"];
  if (access && NEGATIVE_ACCESS.has(access)) {
    // A generic restriction can be lifted by an explicit foot permission,
    // already handled above; here we have none.
    return "no";
  }
  const highway = tags["highway"];
  if (highway === "motorway" || highway === "motorway_link") return "no";
  return "unknown";
}

const TRAFFIC_BY_HIGHWAY: Record<string, TrafficExposure> = {
  footway: "none",
  path: "none",
  pedestrian: "none",
  steps: "none",
  track: "none",
  cycleway: "low",
  living_street: "low",
  residential: "low",
  service: "low",
  unclassified: "medium",
  tertiary: "medium",
  tertiary_link: "medium",
  secondary: "high",
  secondary_link: "high",
  primary: "high",
  primary_link: "high",
};

export function classifyTraffic(tags: OsmTags): TrafficExposure {
  const highway = tags["highway"];
  if (!highway) return "unknown";
  const base = TRAFFIC_BY_HIGHWAY[highway];
  if (!base) return "unknown";
  // A mapped sidewalk / segregated footway drops exposure by one notch.
  const sidewalk = tags["sidewalk"];
  if (
    base === "high" &&
    sidewalk &&
    sidewalk !== "no" &&
    sidewalk !== "none"
  ) {
    return "medium";
  }
  return base;
}

const RUNNABLE_GOOD = new Set([
  "footway",
  "path",
  "pedestrian",
  "track",
  "living_street",
  "residential",
]);
const RUNNABLE_OK = new Set([
  "cycleway",
  "service",
  "unclassified",
  "tertiary",
  "tertiary_link",
]);
const RUNNABLE_POOR = new Set([
  "secondary",
  "secondary_link",
  "primary",
  "primary_link",
  "steps",
]);

export function classifyRunnability(tags: OsmTags): Runnability {
  if (classifyAccess(tags) === "no") return "disallowed";
  const highway = tags["highway"];
  if (!highway) return "poor";
  if (RUNNABLE_GOOD.has(highway)) return "good";
  if (RUNNABLE_OK.has(highway)) return "ok";
  if (RUNNABLE_POOR.has(highway)) return "poor";
  return "poor";
}

const PATH_HIGHWAYS = new Set([
  "footway",
  "path",
  "pedestrian",
  "steps",
  "bridleway",
  "cycleway",
  "track",
  "corridor",
]);
const RESIDENTIAL_HIGHWAYS = new Set([
  "residential",
  "living_street",
  "service",
  "unclassified",
]);
const THROUGH_HIGHWAYS = new Set([
  "tertiary",
  "tertiary_link",
  "secondary",
  "secondary_link",
  "primary",
  "primary_link",
  "road",
]);

/**
 * Coarse physical class — does the runner treat this as a path, a residential
 * street, or a road to be crossed? A mapped sidewalk counts as roadside, not a
 * path. Untagged ways stay `unknown` (never assumed to be a road).
 */
export function classifyWayKind(tags: OsmTags): WayKind {
  const hw = tags["highway"];
  if (!hw) return "unknown";
  if (PATH_HIGHWAYS.has(hw)) {
    return tags["footway"] === "sidewalk" ? "residential" : "path";
  }
  if (RESIDENTIAL_HIGHWAYS.has(hw)) return "residential";
  if (THROUGH_HIGHWAYS.has(hw)) return "through-road";
  return "unknown";
}

export function classifyLit(tags: OsmTags): boolean | undefined {
  const lit = tags["lit"];
  if (lit === "yes" || lit === "24/7") return true;
  if (lit === "no") return false;
  return undefined;
}

export function isCrossing(tags: OsmTags): boolean {
  return tags["highway"] === "crossing" || tags["footway"] === "crossing";
}

export function isOneway(tags: OsmTags): boolean {
  // Oneway almost never matters for running; honour it only for explicit
  // foot-relevant oneway tags.
  return tags["oneway:foot"] === "yes";
}
