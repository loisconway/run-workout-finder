import {
  type LatLng,
  type Result,
  type SessionPlan,
  appError,
  err,
  ok,
} from "@/core";
import { parseWorkout } from "@/workout/parse-structured";
import { PROFILES } from "@/recommend/scoring/profiles";
import { planSessions } from "./session-planner";
import type { Services } from "./container";

/**
 * The pure-ish core behind `POST /api/session`: validate an untrusted request
 * body, then plan. Kept separate from the Next route shell so it can be tested
 * with a fake `Services` and no HTTP.
 */

export interface SessionResponse {
  sessions: SessionPlan[];
}

const MAX_OPTIONS = 5;

function parseLatLng(value: unknown, field: string): Result<LatLng> {
  if (typeof value !== "object" || value === null) {
    return err(appError("invalid_input", `${field} must be an object { lat, lng }`));
  }
  const o = value as Record<string, unknown>;
  const lat = o["lat"];
  const lng = o["lng"];
  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    return err(appError("invalid_input", `${field}.lat must be a number in [-90, 90]`));
  }
  if (typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return err(appError("invalid_input", `${field}.lng must be a number in [-180, 180]`));
  }
  return ok({ lat, lng });
}

export async function handleSessionRequest(
  services: Services,
  body: unknown,
): Promise<Result<SessionResponse>> {
  if (typeof body !== "object" || body === null) {
    return err(appError("invalid_input", "request body must be a JSON object"));
  }
  const b = body as Record<string, unknown>;

  const start = parseLatLng(b["start"], "start");
  if (!start.ok) return start;

  let end: LatLng | undefined;
  if (b["end"] !== undefined && b["end"] !== null) {
    const parsed = parseLatLng(b["end"], "end");
    if (!parsed.ok) return parsed;
    end = parsed.value;
  }

  const workout = parseWorkout(b["workout"]);
  if (!workout.ok) return workout;

  let profile: string | undefined;
  if (b["profile"] !== undefined && b["profile"] !== null) {
    if (typeof b["profile"] !== "string" || !(b["profile"] in PROFILES)) {
      return err(
        appError("invalid_input", `profile must be one of: ${Object.keys(PROFILES).join(", ")}`),
      );
    }
    profile = b["profile"];
  }

  let count = 3;
  if (b["count"] !== undefined) {
    const c = b["count"];
    if (typeof c !== "number" || !Number.isInteger(c) || c < 1 || c > MAX_OPTIONS) {
      return err(appError("invalid_input", `count must be an integer 1–${MAX_OPTIONS}`));
    }
    count = c;
  }

  const planned = await planSessions(
    services,
    {
      workout: workout.value,
      start: start.value,
      ...(end ? { end } : {}),
      ...(profile ? { profile } : {}),
    },
    { count },
  );
  if (!planned.ok) return planned;
  return ok({ sessions: planned.value });
}
