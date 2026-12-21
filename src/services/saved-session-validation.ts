import { type Result, type SessionPlan, appError, err, ok } from "@/core";

/**
 * Structural validation of an untrusted `SessionPlan` posted for saving.
 *
 * The browser sends back a plan the server produced earlier, but nothing stops
 * a client sending anything — so check every field the app later reads or
 * renders, and bound the size. (React escapes all rendered text, so this is
 * about integrity and storage abuse, not markup injection.)
 */

/** Total geometry points across a plan. Real plans are a few thousand. */
export const MAX_PLAN_POINTS = 50_000;
export const MAX_SECTIONS = 500;
const MAX_LABEL = 200;

const SECTION_KINDS = new Set(["warmup", "work", "recovery", "cooldown"]);
const EFFORTS = new Set(["hard", "tempo", "steady", "easy", "jog", "walk"]);
const ROUTE_TYPES = new Set(["loop", "out_and_back", "straight", "repeated_circuit"]);

class Invalid extends Error {}

type Obj = Record<string, unknown>;

function fail(path: string, what: string): never {
  throw new Invalid(`${path ? `plan.${path}` : "plan"} ${what}`);
}

function obj(v: unknown, path: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) fail(path, "must be an object");
  return v as Obj;
}

function num(v: unknown, path: string, min = -Infinity): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min) fail(path, "must be a finite number");
  return v;
}

function int(v: unknown, path: string, min = 0): number {
  if (!Number.isInteger(v) || (v as number) < min) fail(path, `must be an integer ≥ ${min}`);
  return v as number;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== "boolean") fail(path, "must be a boolean");
  return v;
}

function str(v: unknown, path: string, max = MAX_LABEL): string {
  if (typeof v !== "string" || v.length > max) fail(path, `must be a string of ≤ ${max} chars`);
  return v;
}

function oneOf(v: unknown, set: Set<string>, path: string): void {
  if (typeof v !== "string" || !set.has(v)) fail(path, `must be one of ${[...set].join(", ")}`);
}

interface Budget {
  points: number;
}

function latLng(v: unknown, path: string): void {
  const o = obj(v, path);
  const lat = num(o["lat"], `${path}.lat`);
  const lng = num(o["lng"], `${path}.lng`);
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) fail(path, "is out of range");
}

function geometry(v: unknown, path: string, budget: Budget): void {
  if (!Array.isArray(v)) fail(path, "must be an array of { lat, lng }");
  budget.points += v.length;
  if (budget.points > MAX_PLAN_POINTS) fail(path, `pushes the plan past ${MAX_PLAN_POINTS} points`);
  for (let i = 0; i < v.length; i++) latLng(v[i], `${path}[${i}]`);
}

function leg(v: unknown, path: string, budget: Budget): void {
  const o = obj(v, path);
  num(o["requestedMeters"], `${path}.requestedMeters`, 0);
  num(o["routedMeters"], `${path}.routedMeters`, 0);
  num(o["estimatedDurationSeconds"], `${path}.estimatedDurationSeconds`, 0);
  geometry(o["geometry"], `${path}.geometry`, budget);
  latLng(o["from"], `${path}.from`);
  latLng(o["to"], `${path}.to`);
}

function venue(v: unknown, path: string, budget: Budget): void {
  const o = obj(v, path);
  str(o["candidateId"], `${path}.candidateId`);
  oneOf(o["type"], ROUTE_TYPES, `${path}.type`);
  num(o["unitMeters"], `${path}.unitMeters`, 0);
  int(o["repetitions"], `${path}.repetitions`);
  const exec = obj(o["execution"], `${path}.execution`);
  str(exec["summary"], `${path}.execution.summary`);
  geometry(o["path"], `${path}.path`, budget);
  if (o["greenSpaceName"] !== undefined) str(o["greenSpaceName"], `${path}.greenSpaceName`);
}

function section(v: unknown, path: string, budget: Budget): void {
  const o = obj(v, path);
  oneOf(o["kind"], SECTION_KINDS, `${path}.kind`);
  int(o["sequence"], `${path}.sequence`);
  str(o["label"], `${path}.label`);
  geometry(o["geometry"], `${path}.geometry`, budget);
  num(o["distanceMeters"], `${path}.distanceMeters`, 0);
  num(o["estimatedDurationSeconds"], `${path}.estimatedDurationSeconds`, 0);
  bool(o["distanceIsEstimate"], `${path}.distanceIsEstimate`);
  bool(o["retracesPreviousGeometry"], `${path}.retracesPreviousGeometry`);
  if (o["effort"] !== undefined) oneOf(o["effort"], EFFORTS, `${path}.effort`);
  if (o["repIndex"] !== undefined) int(o["repIndex"], `${path}.repIndex`, 1);
}

export function validateSessionPlan(value: unknown): Result<SessionPlan> {
  try {
    const p = obj(value, "");
    const budget: Budget = { points: 0 };

    obj(p["workout"], "workout");
    latLng(p["start"], "start");
    latLng(p["end"], "end");
    bool(p["endIsStart"], "endIsStart");
    if (p["warmup"] !== undefined) leg(p["warmup"], "warmup", budget);
    if (p["cooldown"] !== undefined) leg(p["cooldown"], "cooldown", budget);
    if (p["venue"] !== undefined) venue(p["venue"], "venue", budget);

    const sections = p["sections"];
    if (!Array.isArray(sections) || sections.length === 0 || sections.length > MAX_SECTIONS) {
      fail("sections", `must be a non-empty array of ≤ ${MAX_SECTIONS}`);
    }
    sections.forEach((s, i) => section(s, `sections[${i}]`, budget));

    const totals = obj(p["totals"], "totals");
    num(totals["distanceMeters"], "totals.distanceMeters", 0);
    num(totals["movingDistanceMeters"], "totals.movingDistanceMeters", 0);
    num(totals["estimatedDurationSeconds"], "totals.estimatedDurationSeconds", 0);
    bool(totals["distanceHasEstimates"], "totals.distanceHasEstimates");

    geometry(p["geometry"], "geometry", budget);
    str(p["attribution"], "attribution", 1000);

    return ok(value as SessionPlan);
  } catch (e) {
    if (e instanceof Invalid) return err(appError("invalid_input", e.message));
    throw e;
  }
}
