import type { Result } from "./result";
import type { SessionPlan } from "./session";

/**
 * Saved sessions — a `SessionPlan` the runner chose to keep.
 *
 * There are no user accounts. Ownership is an anonymous, random per-browser
 * key (an httpOnly cookie); the store only ever sees its SHA-256 hash. A saved
 * session is visible to:
 *  - its owner (listed under "your saved sessions", deletable), and
 *  - anyone holding its unguessable id (the share link).
 *
 * A plan includes its start point, which is often near where someone lives —
 * so saved sessions are never listed publicly and share pages are `noindex`.
 */

/** Listing view: everything except the (large) plan geometry. */
export interface SavedSessionSummary {
  /** Unguessable, URL-safe. Doubles as the share-link capability. */
  id: string;
  name: string;
  /** Epoch ms. */
  createdAt: number;
  distanceMeters: number;
  estimatedDurationSeconds: number;
  /** e.g. "loop · 400 m × 6", or "easy run" when there's no venue. */
  description: string;
}

export interface SavedSession extends SavedSessionSummary {
  plan: SessionPlan;
}

export interface NewSavedSession {
  id: string;
  ownerKeyHash: string;
  name: string;
  createdAt: number;
  plan: SessionPlan;
}

/** Storage port. Adapters live in `services/storage/`. */
export interface SessionStore {
  save(input: NewSavedSession): Promise<Result<SavedSession>>;
  /** `null` when no session has that id. */
  get(id: string): Promise<Result<SavedSession | null>>;
  /** Newest first. */
  listByOwner(ownerKeyHash: string, limit: number): Promise<Result<SavedSessionSummary[]>>;
  /** `false` when nothing matched — absent, or owned by someone else. */
  delete(id: string, ownerKeyHash: string): Promise<Result<boolean>>;
}

/** Short human description of a plan, for lists. */
export function describeSessionPlan(plan: SessionPlan): string {
  const v = plan.venue;
  if (!v) return "continuous run";
  return `${v.type.replace(/_/g, "-")} · ${v.unitMeters} m × ${v.repetitions}`;
}
