import { NextResponse, type NextRequest } from "next/server";
import { getSessionStore } from "@/services/container";
import { httpStatusForError } from "@/services/http-status";
import { clientKeyFromRequest, getSavedSessionsRateLimiter } from "@/services/rate-limit";
import {
  OWNER_COOKIE,
  handleDeleteSession,
  handleGetSession,
  parseOwnerKey,
} from "@/services/saved-sessions-request";

/**
 * GET    /api/saved-sessions/:id  → { session: SavedSession }  (anyone with the id)
 * DELETE /api/saved-sessions/:id  → 204                        (owner only)
 */

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

function limited(req: Request): NextResponse | null {
  const limit = getSavedSessionsRateLimiter().take(clientKeyFromRequest(req));
  if (limit.allowed) return null;
  return NextResponse.json(
    { error: "too many requests", kind: "rate_limited" },
    { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
  );
}

export async function GET(req: NextRequest, { params }: Ctx): Promise<Response> {
  const blocked = limited(req);
  if (blocked) return blocked;

  const { id } = await params;
  const result = await handleGetSession(getSessionStore(), id);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error.message, kind: result.error.kind },
      { status: httpStatusForError(result.error.kind) },
    );
  }
  return NextResponse.json(
    { session: result.value },
    { headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } },
  );
}

export async function DELETE(req: NextRequest, { params }: Ctx): Promise<Response> {
  const blocked = limited(req);
  if (blocked) return blocked;

  const { id } = await params;
  const ownerKey = parseOwnerKey(req.cookies.get(OWNER_COOKIE)?.value);
  const result = await handleDeleteSession(getSessionStore(), id, ownerKey);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error.message, kind: result.error.kind },
      { status: httpStatusForError(result.error.kind) },
    );
  }
  return new NextResponse(null, { status: 204 });
}
