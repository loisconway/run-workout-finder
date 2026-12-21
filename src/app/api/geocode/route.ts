import { NextResponse } from "next/server";
import { getServices } from "@/services/container";
import { handleGeocodeRequest, handleReverseGeocodeRequest } from "@/services/geocode-request";
import { httpStatusForError } from "@/services/http-status";
import { clientKeyFromRequest, getGeocodeRateLimiter } from "@/services/rate-limit";

/**
 * GET /api/geocode?q=<place>&lat=<n>&lng=<n>
 * → { results: GeocodeResult[] }  (lat/lng bias the search when present)
 *
 * GET /api/geocode?lat=<n>&lng=<n>  (no `q`)
 * → { result: GeocodeResult | null }  — reverse lookup, used to label a
 * map-picked point.
 */

export const maxDuration = 15;

export async function GET(req: Request): Promise<Response> {
  const limit = getGeocodeRateLimiter().take(clientKeyFromRequest(req));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "too many requests", kind: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const url = new URL(req.url);
  const q = url.searchParams.get("q");
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const at = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;

  if (q === null) {
    const result = await handleReverseGeocodeRequest(getServices().geocoder, at);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error.message },
        { status: httpStatusForError(result.error.kind) },
      );
    }
    return NextResponse.json({ result: result.value });
  }

  const result = await handleGeocodeRequest(getServices().geocoder, q, at);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error.message },
      { status: httpStatusForError(result.error.kind) },
    );
  }
  return NextResponse.json({ results: result.value });
}
