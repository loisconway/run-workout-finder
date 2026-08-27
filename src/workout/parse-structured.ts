import {
  type RecoverySpec,
  type Result,
  type StepTarget,
  type Workout,
  type WorkoutStep,
  type WorkoutStepKind,
  appError,
  err,
  ok,
} from "@/core";

/**
 * Validate and normalise an untrusted structured Workout payload (e.g. from a
 * form or an API request body) into a `Workout`. Hand-rolled, zero-dependency.
 * If we adopt a schema library later it slots in behind this same signature.
 *
 * The natural-language path (later, AI-backed) will produce the same `Workout`
 * shape and reuse this validator on its output.
 */

const STEP_KINDS: WorkoutStepKind[] = [
  "warmup",
  "cooldown",
  "interval",
  "recovery",
  "steady",
  "tempo",
];

interface RawStep {
  kind?: unknown;
  target?: unknown;
  repeat?: unknown;
  recovery?: unknown;
  paceSecPerKm?: unknown;
  note?: unknown;
}

const RECOVERY_EFFORTS = ["jog", "walk", "static"] as const;

function parseRecovery(raw: unknown, path: string): Result<RecoverySpec | undefined> {
  if (raw === undefined) return ok(undefined);
  if (typeof raw !== "object" || raw === null) return fail(`${path}.recovery must be an object`);
  const r = raw as Record<string, unknown>;
  const target = parseTarget(r["target"], `${path}.recovery`);
  if (!target.ok) return target;
  let effort: RecoverySpec["effort"];
  if (r["effort"] !== undefined) {
    if (!RECOVERY_EFFORTS.includes(r["effort"] as (typeof RECOVERY_EFFORTS)[number])) {
      return fail(`${path}.recovery.effort must be one of: ${RECOVERY_EFFORTS.join(", ")}`);
    }
    effort = r["effort"] as RecoverySpec["effort"];
  }
  return ok({ target: target.value, ...(effort ? { effort } : {}) });
}

interface RawWorkout {
  steps?: unknown;
  source?: unknown;
  rawText?: unknown;
}

function fail(message: string): Result<never> {
  return err(appError("invalid_input", message));
}

function parseTarget(raw: unknown, path: string): Result<StepTarget> {
  if (typeof raw !== "object" || raw === null) return fail(`${path}.target must be an object`);
  const t = raw as Record<string, unknown>;
  if (t["mode"] === "distance") {
    const d = t["distanceMeters"];
    if (typeof d !== "number" || !Number.isFinite(d) || d <= 0) {
      return fail(`${path}.target.distanceMeters must be a positive number`);
    }
    return ok({ mode: "distance", distanceMeters: d });
  }
  if (t["mode"] === "time") {
    const s = t["durationSeconds"];
    if (typeof s !== "number" || !Number.isFinite(s) || s <= 0) {
      return fail(`${path}.target.durationSeconds must be a positive number`);
    }
    return ok({ mode: "time", durationSeconds: s });
  }
  return fail(`${path}.target.mode must be "distance" or "time"`);
}

function parsePace(
  raw: unknown,
  path: string,
): Result<WorkoutStep["paceSecPerKm"]> {
  if (raw === undefined) return ok(undefined);
  if (typeof raw !== "object" || raw === null) return fail(`${path}.paceSecPerKm must be an object`);
  const p = raw as Record<string, unknown>;
  const out: { min?: number; max?: number } = {};
  for (const key of ["min", "max"] as const) {
    const v = p[key];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) {
      return fail(`${path}.paceSecPerKm.${key} must be a positive number`);
    }
    out[key] = v;
  }
  return ok(Object.keys(out).length ? out : undefined);
}

function parseStep(raw: RawStep, index: number): Result<WorkoutStep> {
  const path = `steps[${index}]`;
  if (!STEP_KINDS.includes(raw.kind as WorkoutStepKind)) {
    return fail(`${path}.kind must be one of: ${STEP_KINDS.join(", ")}`);
  }
  const target = parseTarget(raw.target, path);
  if (!target.ok) return target;

  let repeat = 1;
  if (raw.repeat !== undefined) {
    if (
      typeof raw.repeat !== "number" ||
      !Number.isInteger(raw.repeat) ||
      raw.repeat < 1 ||
      raw.repeat > 60
    ) {
      return fail(`${path}.repeat must be an integer between 1 and 60`);
    }
    repeat = raw.repeat;
  }

  const pace = parsePace(raw.paceSecPerKm, path);
  if (!pace.ok) return pace;

  const recovery = parseRecovery(raw.recovery, path);
  if (!recovery.ok) return recovery;

  if (raw.note !== undefined && typeof raw.note !== "string") {
    return fail(`${path}.note must be a string`);
  }

  return ok({
    kind: raw.kind as WorkoutStepKind,
    target: target.value,
    repeat,
    ...(recovery.value ? { recovery: recovery.value } : {}),
    ...(pace.value ? { paceSecPerKm: pace.value } : {}),
    ...(raw.note !== undefined ? { note: raw.note } : {}),
  });
}

export function parseWorkout(input: unknown): Result<Workout> {
  if (typeof input !== "object" || input === null) return fail("workout must be an object");
  const raw = input as RawWorkout;

  if (!Array.isArray(raw.steps) || raw.steps.length === 0) {
    return fail("workout.steps must be a non-empty array");
  }
  if (raw.steps.length > 40) return fail("workout.steps is unreasonably long (>40)");

  const steps: WorkoutStep[] = [];
  for (let i = 0; i < raw.steps.length; i++) {
    const parsed = parseStep(raw.steps[i] as RawStep, i);
    if (!parsed.ok) return parsed;
    steps.push(parsed.value);
  }

  const source = raw.source === "natural-language" ? "natural-language" : "structured";
  if (raw.rawText !== undefined && typeof raw.rawText !== "string") {
    return fail("workout.rawText must be a string");
  }

  return ok({
    steps,
    source,
    ...(raw.rawText !== undefined ? { rawText: raw.rawText } : {}),
  });
}
