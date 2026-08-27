import type { BBox, LatLng } from "@/core";
import { bboxCenter } from "@/core";

/**
 * Quantised, geohash-style cache keys so that two nearby searches reuse the
 * same cached geographic data instead of re-hitting Overpass.
 *
 * Approach: snap the query's centre to a fixed grid, and bucket the requested
 * radius. A key therefore identifies a *tile of ground at a zoom level*, not an
 * exact query. `snappedBBoxFor` returns the padded box we should actually fetch
 * and cache for that tile, so a cache hit always covers the caller's request.
 */

/** ~0.01° ≈ 1.1 km of latitude. Grid step for centre snapping. */
const GRID_DEG = 0.01;

/** Radius buckets, metres. A request is served by the smallest bucket that fits. */
const RADIUS_BUCKETS_M = [500, 1000, 2000, 4000] as const;

function snap(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/** 5 decimal places ≈ 1 m; enough to make the key stable and readable. */
function fmt(n: number): string {
  return n.toFixed(5);
}

export function radiusBucketMeters(requestedRadiusM: number): number {
  for (const b of RADIUS_BUCKETS_M) {
    if (requestedRadiusM <= b) return b;
  }
  return RADIUS_BUCKETS_M[RADIUS_BUCKETS_M.length - 1]!;
}

export interface GeoTile {
  /** Snapped centre of the tile. */
  center: LatLng;
  /** Radius bucket, metres. */
  radiusMeters: number;
  /** Stable string key. */
  key: string;
}

export function geoTileFor(center: LatLng, requestedRadiusM: number): GeoTile {
  const snapped: LatLng = {
    lat: snap(center.lat, GRID_DEG),
    lng: snap(center.lng, GRID_DEG),
  };
  const radiusMeters = radiusBucketMeters(requestedRadiusM);
  return {
    center: snapped,
    radiusMeters,
    key: `net:v1:${fmt(snapped.lat)},${fmt(snapped.lng)}:r${radiusMeters}`,
  };
}

export function geoTileForBBox(bbox: BBox): GeoTile {
  // Approximate the bbox by its centre and half-diagonal.
  const c = bboxCenter(bbox);
  const halfLatM = ((bbox.north - bbox.south) / 2) * 111_320;
  const halfLngM =
    ((bbox.east - bbox.west) / 2) *
    111_320 *
    Math.cos((c.lat * Math.PI) / 180);
  const radius = Math.sqrt(halfLatM ** 2 + halfLngM ** 2);
  return geoTileFor(c, radius);
}
