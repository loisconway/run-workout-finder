import { EARTH_RADIUS_M } from "./constants";

// ---------------------------------------------------------------------------
// Geographic primitive types
// ---------------------------------------------------------------------------

/** A WGS84 coordinate. Order is always { lat, lng } in this codebase. */
export interface LatLng {
  lat: number;
  lng: number;
}

/** An axis-aligned bounding box in degrees. */
export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** An ordered polyline. May be open (a segment) or closed (first ≈ last). */
export type Path = LatLng[];

// ---------------------------------------------------------------------------
// Coordinate maths — small, dependency-free, good enough for city-scale runs.
// ---------------------------------------------------------------------------

const DEG2RAD = Math.PI / 180;

export function toRadians(deg: number): number {
  return deg * DEG2RAD;
}

/** Great-circle distance between two points, in metres (haversine). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from `a` to `b`, in degrees clockwise from north (0–360). */
export function bearingDegrees(a: LatLng, b: LatLng): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLng = toRadians(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) / DEG2RAD + 360) % 360;
}

/** Smallest absolute difference between two bearings, in degrees (0–180). */
export function bearingDeltaDegrees(b1: number, b2: number): number {
  const d = Math.abs(((b1 - b2 + 540) % 360) - 180);
  return d;
}

/** Total length of a path, in metres. */
export function pathLengthMeters(path: Path): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += haversineMeters(path[i - 1]!, path[i]!);
  }
  return total;
}

/** True when a path's endpoints are within `toleranceM` of each other. */
export function isClosedPath(path: Path, toleranceM = 25): boolean {
  if (path.length < 3) return false;
  return haversineMeters(path[0]!, path[path.length - 1]!) <= toleranceM;
}

// ---------------------------------------------------------------------------
// Bounding boxes
// ---------------------------------------------------------------------------

/**
 * A square-ish bounding box centred on `center` with the given radius in metres.
 * Uses a local equirectangular approximation — fine for a few km.
 */
export function bboxAround(center: LatLng, radiusM: number): BBox {
  const latDelta = (radiusM / EARTH_RADIUS_M) / DEG2RAD;
  const lngDelta =
    (radiusM / (EARTH_RADIUS_M * Math.cos(toRadians(center.lat)))) / DEG2RAD;
  return {
    south: center.lat - latDelta,
    north: center.lat + latDelta,
    west: center.lng - lngDelta,
    east: center.lng + lngDelta,
  };
}

export function bboxContains(box: BBox, p: LatLng): boolean {
  return (
    p.lat >= box.south &&
    p.lat <= box.north &&
    p.lng >= box.west &&
    p.lng <= box.east
  );
}

/** True when `inner` lies entirely within `outer`. */
export function bboxCovers(outer: BBox, inner: BBox): boolean {
  return (
    outer.south <= inner.south &&
    outer.north >= inner.north &&
    outer.west <= inner.west &&
    outer.east >= inner.east
  );
}

export function bboxCenter(box: BBox): LatLng {
  return {
    lat: (box.south + box.north) / 2,
    lng: (box.west + box.east) / 2,
  };
}

/** Expand a bbox outward by `metres` on every side. */
export function bboxPad(box: BBox, metres: number): BBox {
  const c = bboxCenter(box);
  const latDelta = (metres / EARTH_RADIUS_M) / DEG2RAD;
  const lngDelta =
    (metres / (EARTH_RADIUS_M * Math.cos(toRadians(c.lat)))) / DEG2RAD;
  return {
    south: box.south - latDelta,
    north: box.north + latDelta,
    west: box.west - lngDelta,
    east: box.east + lngDelta,
  };
}
