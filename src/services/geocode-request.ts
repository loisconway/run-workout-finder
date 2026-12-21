import {
  type GeocodeResult,
  type Geocoder,
  type LatLng,
  type Result,
  appError,
  err,
} from "@/core";

/**
 * The core behind `GET /api/geocode`: forward place search. Separate from the
 * Next route shell so it can be tested with a fake `Geocoder`.
 */
export async function handleGeocodeRequest(
  geocoder: Geocoder,
  query: string | null,
  near?: LatLng,
): Promise<Result<GeocodeResult[]>> {
  const q = (query ?? "").trim();
  if (q.length < 2) {
    return err(appError("invalid_input", "query must be at least 2 characters"));
  }
  return geocoder.search(q, near);
}

/**
 * The core behind reverse lookup (`GET /api/geocode?lat=&lng=`, no `q`) — used
 * to label a point the user drops a pin on when picking a start on the map.
 */
export async function handleReverseGeocodeRequest(
  geocoder: Geocoder,
  at: LatLng | undefined,
): Promise<Result<GeocodeResult | null>> {
  if (!at || !Number.isFinite(at.lat) || !Number.isFinite(at.lng)) {
    return err(appError("invalid_input", "lat and lng must be finite numbers"));
  }
  return geocoder.reverse(at);
}
