import {
  type BBox,
  type GreenSpace,
  type GreenSpaceAccess,
  type GreenSpaceKind,
  type LatLng,
  type Path,
  ringAreaSqM,
} from "@/core";
import type { OsmTags } from "./tags";

/**
 * Reconstruct `GreenSpace` polygons from an Overpass `out geom` response —
 * closed ways and multipolygon relations tagged as open green space. Pure.
 *
 * Holes (inner rings) are intentionally ignored: a path that happens to fall in
 * a hole would be wrongly counted as "in the park", but that is rare and the
 * cost of getting it wrong is low (a slightly optimistic score, never a safety
 * or legality problem).
 */

interface OverpassGeomPoint {
  lat: number;
  lon: number;
}
interface OverpassWay {
  type: "way";
  id: number;
  geometry?: Array<OverpassGeomPoint | null>;
  tags?: OsmTags;
}
interface OverpassRelationMember {
  type: string;
  role?: string;
  geometry?: Array<OverpassGeomPoint | null>;
}
interface OverpassRelation {
  type: "relation";
  id: number;
  members?: OverpassRelationMember[];
  tags?: OsmTags;
}

/** Green spaces smaller than this are dropped (verges, planters, tiny gardens). */
const MIN_AREA_SQM = 4000;

function classify(tags: OsmTags): GreenSpaceKind | undefined {
  const leisure = tags["leisure"];
  const landuse = tags["landuse"];
  const natural = tags["natural"];

  if (leisure === "nature_reserve") return "nature_reserve";
  if (leisure === "park") return "park";
  if (leisure === "recreation_ground" || landuse === "recreation_ground") {
    return "recreation_ground";
  }
  if (leisure === "common" || leisure === "village_green" || landuse === "village_green") {
    return "common";
  }
  if (leisure === "dog_park") return "recreation_ground";
  if (landuse === "cemetery") return "cemetery";
  if (natural === "wood" || landuse === "forest") return "woodland";
  if (
    natural === "grassland" ||
    natural === "heath" ||
    natural === "scrub" ||
    landuse === "meadow" ||
    landuse === "grass"
  ) {
    return "grassland";
  }
  return undefined;
}

const RESTRICTED_ACCESS = new Set(["private", "no", "permit", "members"]);
const OPEN_FOOT = new Set(["yes", "designated", "permissive", "official"]);

function classifyAccess(tags: OsmTags): GreenSpaceAccess {
  const foot = tags["foot"];
  if (foot && OPEN_FOOT.has(foot)) return "public";
  if (foot && RESTRICTED_ACCESS.has(foot)) return "restricted";
  const access = tags["access"];
  if (access && RESTRICTED_ACCESS.has(access)) return "restricted";
  if (access === "yes" || access === "public") return "public";
  return "unknown";
}

function toRing(geometry: Array<OverpassGeomPoint | null> | undefined): Path | undefined {
  if (!geometry || geometry.length < 4) return undefined;
  const pts: LatLng[] = [];
  for (const g of geometry) {
    if (!g) return undefined;
    pts.push({ lat: g.lat, lng: g.lon });
  }
  // Drop the repeated closing vertex if present.
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  if (first.lat === last.lat && first.lng === last.lng) pts.pop();
  return pts.length >= 3 ? pts : undefined;
}

function bboxOf(rings: Path[]): BBox {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const ring of rings) {
    for (const p of ring) {
      if (p.lat < south) south = p.lat;
      if (p.lat > north) north = p.lat;
      if (p.lng < west) west = p.lng;
      if (p.lng > east) east = p.lng;
    }
  }
  return { south, west, north, east };
}

export function extractGreenSpaces(raw: unknown): GreenSpace[] {
  if (typeof raw !== "object" || raw === null || !("elements" in raw)) return [];
  const elements = (raw as { elements?: unknown[] }).elements ?? [];

  const spaces: GreenSpace[] = [];

  for (const el of elements) {
    if (typeof el !== "object" || el === null) continue;
    const e = el as OverpassWay | OverpassRelation | { type: string };

    if (e.type === "way") {
      const way = e as OverpassWay;
      if (way.tags?.["highway"]) continue; // that's network, not green space
      const kind = classify(way.tags ?? {});
      if (!kind) continue;
      const ring = toRing(way.geometry);
      if (!ring) continue;
      const area = ringAreaSqM(ring);
      if (area < MIN_AREA_SQM) continue;
      spaces.push({
        id: `osm:way:${way.id}`,
        ...(way.tags?.["name"] ? { name: way.tags["name"] } : {}),
        kind,
        access: classifyAccess(way.tags ?? {}),
        rings: [ring],
        bbox: bboxOf([ring]),
        areaSqM: Math.round(area),
      });
    } else if (e.type === "relation") {
      const rel = e as OverpassRelation;
      const kind = classify(rel.tags ?? {});
      if (!kind) continue;
      const rings: Path[] = [];
      for (const m of rel.members ?? []) {
        if (m.type !== "way" || (m.role && m.role !== "outer")) continue;
        const ring = toRing(m.geometry);
        if (ring) rings.push(ring);
      }
      if (rings.length === 0) continue;
      const area = rings.reduce((sum, r) => sum + ringAreaSqM(r), 0);
      if (area < MIN_AREA_SQM) continue;
      spaces.push({
        id: `osm:relation:${rel.id}`,
        ...(rel.tags?.["name"] ? { name: rel.tags["name"] } : {}),
        kind,
        access: classifyAccess(rel.tags ?? {}),
        rings,
        bbox: bboxOf(rings),
        areaSqM: Math.round(area),
      });
    }
  }

  return spaces;
}
