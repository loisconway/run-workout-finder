import { NextResponse, type NextRequest } from "next/server";
import { getSessionStore } from "@/services/container";
import { httpStatusForError } from "@/services/http-status";
import { clientKeyFromRequest, getSavedSessionsRateLimiter } from "@/services/rate-limit";
import {
  MAX_SAVE_BODY_BYTES,
  OWNER_COOKIE,
  handleListSessions,
  handleSaveSession,
  newOwnerKey,
  parseOwnerKey,
} from "@/services/saved-sessions-request";
import type { AppError } from "@/core";

/**
 * GET  /api/saved-sessions        → { sessions: SavedSessionSummary[] }  (this browser's)
 * POST /api/saved-sessions        { plan: SessionPlan, name? } → 201 { session: SavedSession }
 *
 * The anonymous owner cookie is issued on the first save.
 */

export const runtime = "nodejs";

const OWNER_COOKIE_MAX_AGE = 60 * 60 * 24 * 400; // ~13 months, the browser cap

function errorResponse(error: AppError, headers?: HeadersInit): NextResponse {
  return NextResponse.json(
    { error: error.message, kind: error.kind },
    { status: httpStatusForError(error.kind), ...(headers ? { headers } : {}) },
  );
}

function rateLimited(req: Request): NextResponse | null {
  const limit = getSavedSessionsRateLimiter().take(clientKeyFromRequest(req));
  if (limit.allowed) return null;
  return errorResponse(
    { kind: "rate_limited", message: "too many requests" },
    { "Retry-After": String(limit.retryAfterSeconds) },
  );
}

export async function GET(req: NextRequest): Promise<Response> {
  const limited = rateLimited(req);
  if (limited) return limited;

  const ownerKey = parseOwnerKey(req.cookies.get(OWNER_COOKIE)?.value);
  const result = await handleListSessions(getSessionStore(), ownerKey);
  if (!result.ok) return errorResponse(result.error);
  return NextResponse.json(
    { sessions: result.value },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(req: NextRequest): Promise<Response> {
  const limited = rateLimited(req);
  if (limited) return limited;

  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_SAVE_BODY_BYTES) {
    return NextResponse.json({ error: "request body too large" }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "request body must be valid JSON" }, { status: 400 });
  }

  const existing = parseOwnerKey(req.cookies.get(OWNER_COOKIE)?.value);
  const ownerKey = existing ?? newOwnerKey();

  const result = await handleSaveSession(getSessionStore(), ownerKey, body);
  if (!result.ok) return errorResponse(result.error);

  const res = NextResponse.json({ session: result.value }, { status: 201 });
  if (!existing) {
    res.cookies.set(OWNER_COOKIE, ownerKey, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: OWNER_COOKIE_MAX_AGE,
    });
  }
  return res;
}
