import {
  type BBox,
  type GreenSpace,
  type LatLng,
  type NetworkEdge,
  type NetworkNode,
  type Result,
  type RunNetwork,
  OSM_ATTRIBUTION,
  appError,
  bboxContains,
  err,
  ok,
  pathLengthMeters,
  pointInRing,
} from "@/core";
import { extractGreenSpaces } from "./green-space";
import {
  classifyAccess,
  classifyLit,
  classifyRunnability,
  classifySurface,
  classifyTraffic,
  classifyWayKind,
  isCrossing,
  isOneway,
  type OsmTags,
} from "./tags";

/**
 * Turns a raw Overpass `out geom` response into a `RunNetwork` whose edges meet
 * only at nodes (ways are split at every shared/junction node). Pure — no I/O.
 */

interface OverpassWay {
  type: "way";
  id: number;
  nodes?: number[];
  geometry?: Array<{ lat: number; lon: number } | null>;
  tags?: OsmTags;
}

interface OverpassResponse {
  elements?: Array<OverpassWay | { type: string }>;
}

function nodeId(osmNodeId: number): string {
  return `osm:node:${osmNodeId}`;
}

function midpoint(path: LatLng[]): LatLng {
  return path[Math.floor(path.length / 2)]!;
}

/**
 * Which green space contains `point`, if any. Prefers the smallest (most
 * specific) when several overlap. bbox-rejects first — cheap for the common
 * "not in any park" case.
 */
function greenSpaceAt(point: LatLng, spaces: GreenSpace[]): string | undefined {
  let bestId: string | undefined;
  let bestArea = Infinity;
  for (const space of spaces) {
    if (!bboxContains(space.bbox, point)) continue;
    if (!space.rings.some((ring) => pointInRing(point, ring))) continue;
    if (space.areaSqM < bestArea) {
      bestArea = space.areaSqM;
      bestId = space.id;
    }
  }
  return bestId;
}

export function normaliseOverpass(
  raw: unknown,
  bbox: BBox,
  source: string,
): Result<RunNetwork> {
  if (typeof raw !== "object" || raw === null || !("elements" in raw)) {
    return err(appError("upstream_malformed", "Overpass response has no elements"));
  }
  const ways = ((raw as OverpassResponse).elements ?? []).filter(
    (e): e is OverpassWay =>
      e.type === "way" &&
      Array.isArray((e as OverpassWay).nodes) &&
      Array.isArray((e as OverpassWay).geometry) &&
      Boolean((e as OverpassWay).tags?.["highway"]),
  );

  const allGreenSpaces = extractGreenSpaces(raw);
  const greenSpaces = allGreenSpaces.filter((g) => g.access !== "restricted");
  const restrictedSpaces = allGreenSpaces.filter((g) => g.access === "restricted");

  // Pass 1: how many ways touch each node? Endpoints and shared nodes are the
  // split points that define graph topology.
  const usageCount = new Map<number, number>();
  for (const way of ways) {
    const seen = new Set<number>();
    for (const nid of way.nodes!) {
      if (!seen.has(nid)) {
        usageCount.set(nid, (usageCount.get(nid) ?? 0) + 1);
        seen.add(nid);
      }
    }
  }

  const nodes = new Map<string, NetworkNode>();
  const edges: NetworkEdge[] = [];

  for (const way of ways) {
    const ids = way.nodes!;
    const geom = way.geometry!;
    if (ids.length !== geom.length || ids.length < 2) continue;
    const tags: OsmTags = way.tags ?? {};

    const runnability = classifyRunnability(tags);
    const access = classifyAccess(tags);
    // Skip ground we must never send a runner onto.
    if (runnability === "disallowed" || access === "no") continue;

    const wayKind = classifyWayKind(tags);
    const surface = classifySurface(tags);
    const traffic = classifyTraffic(tags);
    const lit = classifyLit(tags);
    const crossing = isCrossing(tags);
    const oneway = isOneway(tags);
    const name = tags["name"];

    const isSplitPoint = (index: number): boolean => {
      if (index === 0 || index === ids.length - 1) return true;
      return (usageCount.get(ids[index]!) ?? 0) > 1;
    };

    let segStart = 0;
    for (let i = 1; i < ids.length; i++) {
      if (!isSplitPoint(i)) continue;

      const segIds = ids.slice(segStart, i + 1);
      const segGeom = geom.slice(segStart, i + 1);
      if (segGeom.some((g) => g === null)) {
        segStart = i;
        continue;
      }
      const path: LatLng[] = segGeom.map((g) => ({
        lat: (g as { lat: number; lon: number }).lat,
        lng: (g as { lat: number; lon: number }).lon,
      }));

      // Drop paths that lie inside an explicitly private/members-only green
      // space, unless the way itself carries a public foot permission.
      if (
        access !== "allowed" &&
        greenSpaceAt(midpoint(path), restrictedSpaces) !== undefined
      ) {
        segStart = i;
        continue;
      }

      const fromId = nodeId(segIds[0]!);
      const toId = nodeId(segIds[segIds.length - 1]!);

      if (!nodes.has(fromId)) {
        nodes.set(fromId, { id: fromId, at: path[0]! });
      }
      if (!nodes.has(toId)) {
        nodes.set(toId, { id: toId, at: path[path.length - 1]! });
      }

      const greenSpaceId = greenSpaceAt(midpoint(path), greenSpaces);

      edges.push({
        id: `osm:way:${way.id}:${segStart}`,
        fromNodeId: fromId,
        toNodeId: toId,
        geometry: path,
        lengthMeters: pathLengthMeters(path),
        oneway,
        runnability,
        wayKind,
        surface,
        traffic,
        access,
        ...(lit === undefined ? {} : { lit }),
        isCrossing: crossing,
        ...(name === undefined ? {} : { name }),
        ...(greenSpaceId === undefined ? {} : { greenSpaceId }),
      });

      segStart = i;
    }
  }

  return ok({
    bbox,
    nodes: [...nodes.values()],
    edges,
    greenSpaces,
    source,
    attribution: OSM_ATTRIBUTION,
    fetchedAt: Date.now(),
  });
}
