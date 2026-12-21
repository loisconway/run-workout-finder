import { createHash, randomBytes } from "node:crypto";
import {
  type Result,
  type SavedSession,
  type SavedSessionSummary,
  type SessionStore,
  appError,
  err,
  ok,
} from "@/core";
import { validateSessionPlan } from "./saved-session-validation";

/**
 * The cores behind `/api/saved-sessions` — validation, ownership and ids —
 * kept free of HTTP so they can be tested with a real in-memory store.
 *
 * Ownership: an anonymous random key per browser (httpOnly cookie, set on the
 * first save). Only its SHA-256 reaches the database, so a leaked database
 * can't be used to impersonate owners.
 */

export const OWNER_COOKIE = "rwf_owner";
export const MAX_NAME_LENGTH = 80;
export const MAX_LISTED = 50;
/** Upper bound on a save request body, bytes. Real plans are well under this. */
export const MAX_SAVE_BODY_BYTES = 2_000_000;

/** 128-bit random, base64url (22 chars). */
const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
/** 256-bit random, base64url (43 chars). */
const OWNER_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function newSessionId(): string {
  return randomBytes(16).toString("base64url");
}

export function newOwnerKey(): string {
  return randomBytes(32).toString("base64url");
}

export function isValidSessionId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** A cookie value we issued, or `undefined` for anything else. */
export function parseOwnerKey(raw: string | undefined): string | undefined {
  return raw && OWNER_KEY_PATTERN.test(raw) ? raw : undefined;
}

export function hashOwnerKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export interface SaveDeps {
  now?: () => number;
  newId?: () => string;
}

/** POST — save a plan for this owner. */
export async function handleSaveSession(
  store: SessionStore,
  ownerKey: string,
  body: unknown,
  deps: SaveDeps = {},
): Promise<Result<SavedSession>> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return err(appError("invalid_input", "request body must be a JSON object"));
  }
  const b = body as Record<string, unknown>;

  const plan = validateSessionPlan(b["plan"]);
  if (!plan.ok) return plan;

  let name: string;
  const rawName = b["name"];
  if (rawName === undefined || rawName === null) {
    name = defaultName(plan.value.totals.distanceMeters);
  } else if (typeof rawName !== "string") {
    return err(appError("invalid_input", "name must be a string"));
  } else {
    name = rawName.trim().replace(/\s+/g, " ");
    if (name.length === 0) name = defaultName(plan.value.totals.distanceMeters);
    if (name.length > MAX_NAME_LENGTH) {
      return err(appError("invalid_input", `name must be at most ${MAX_NAME_LENGTH} characters`));
    }
  }

  return store.save({
    id: (deps.newId ?? newSessionId)(),
    ownerKeyHash: hashOwnerKey(ownerKey),
    name,
    createdAt: (deps.now ?? Date.now)(),
    plan: plan.value,
  });
}

/** GET list — this owner's sessions; none yet when there's no owner key. */
export async function handleListSessions(
  store: SessionStore,
  ownerKey: string | undefined,
): Promise<Result<SavedSessionSummary[]>> {
  if (!ownerKey) return ok([]);
  return store.listByOwner(hashOwnerKey(ownerKey), MAX_LISTED);
}

/** GET one — anyone holding the id (the share link) may read it. */
export async function handleGetSession(
  store: SessionStore,
  id: string,
): Promise<Result<SavedSession>> {
  if (!isValidSessionId(id)) return err(appError("not_found", "saved session not found"));
  const found = await store.get(id);
  if (!found.ok) return found;
  if (!found.value) return err(appError("not_found", "saved session not found"));
  return ok(found.value);
}

/**
 * DELETE — owner only. A session owned by someone else reports `not_found`,
 * same as a missing one, so the response never confirms an id exists.
 */
export async function handleDeleteSession(
  store: SessionStore,
  id: string,
  ownerKey: string | undefined,
): Promise<Result<void>> {
  if (!ownerKey || !isValidSessionId(id)) {
    return err(appError("not_found", "saved session not found"));
  }
  const deleted = await store.delete(id, hashOwnerKey(ownerKey));
  if (!deleted.ok) return deleted;
  if (!deleted.value) return err(appError("not_found", "saved session not found"));
  return ok(undefined);
}

function defaultName(distanceMeters: number): string {
  return `${(distanceMeters / 1000).toFixed(1)} km session`;
}
