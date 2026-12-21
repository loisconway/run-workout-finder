import { NextResponse } from "next/server";
import { getServices } from "@/services/container";
import { handleSessionRequest } from "@/services/session-request";
import { httpStatusForError } from "@/services/http-status";
import { clientKeyFromRequest, getSessionRateLimiter } from "@/services/rate-limit";

/**
 * POST /api/session
 * Body: { start: {lat,lng}, end?: {lat,lng}, workout: <structured>, profile?, count? }
 * → { sessions: SessionPlan[] }
 *
 * The backend seam: the browser never calls Overpass / routing directly.
 */

// Overpass + routing + candidate search can run close to its own 25s ceiling
// before the rest of the pipeline even starts; give the route room for that.
// Raise alongside OSM_OVERPASS_TIMEOUT_MS if that's increased, and confirm
// your hosting plan actually honours a value this high (e.g. Vercel's Hobby
// tier caps functions at 10s regardless of this export).
export const maxDuration = 60;

export async function POST(req: Request): Promise<Response> {
  const limit = getSessionRateLimiter().take(clientKeyFromRequest(req));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "too many requests", kind: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "request body must be valid JSON" }, { status: 400 });
  }

  const result = await handleSessionRequest(getServices(), body);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error.message, kind: result.error.kind },
      { status: httpStatusForError(result.error.kind) },
    );
  }
  return NextResponse.json(result.value);
}
