import type {
  ExecutionStrategyKind,
  RepetitionQuality,
  ScoringDimensionKey,
} from "@/core";

/**
 * A named, configurable scoring profile. Weights are relative (normalised at
 * scoring time); `params` are per-dimension knobs. Everything here is
 * PROVISIONAL and meant to be challenged with real examples — see
 * `docs/scoring-model.md`.
 */
export interface ScoringProfile {
  name: string;
  /** Relative weight per dimension. 0 disables a dimension (kept in the breakdown). */
  weights: Record<ScoringDimensionKey, number>;
  /**
   * How hard low data-confidence shrinks the total, 0–1. At `p`, a candidate
   * with confidence `c` keeps `1 − p·(1−c)` of its quality points.
   */
  lowConfidencePenalty: number;
  params: {
    /** Execution sub-score by quality band. */
    executionBand: Record<RepetitionQuality, number>;
    /** Extra sub-score penalty for a non-`direct` execution kind. */
    executionKindPenalty: Record<ExecutionStrategyKind, number>;
    /** Grade (percentage points) over the requirement's budget at which flatness hits 0. */
    flatnessZeroAtOver: number;
    /** Green sub-score for: no green space; a fully-covering discouraged (cemetery) route. */
    greenNeutral: number;
    greenDiscouragedFloor: number;
    /** Anchor distance (m) at which proximity has decayed to ~0.5. */
    proximityHalfMeters: number;
    /** Recovery sub-score when an open route has zero headroom. */
    recoveryFloor: number;
  };
}

const SHARED_PARAMS: ScoringProfile["params"] = {
  executionBand: {
    exact: 1,
    "clean-multi-lap": 0.85,
    "slight-partial": 0.6,
    "awkward-partial": 0.3,
    "too-long": 0.05,
  },
  executionKindPenalty: {
    direct: 0,
    multi_lap: 0.05,
    out_and_back: 0.12,
    partial_lap: 0.15,
  },
  flatnessZeroAtOver: 5,
  greenNeutral: 0.55,
  greenDiscouragedFloor: 0.35,
  proximityHalfMeters: 1300,
  recoveryFloor: 0.3,
};

/**
 * `intervals` — the default. Reflects the stated principles: executability and
 * a simple, uninterrupted, flat route dominate; traffic matters; green space is
 * a small bounded nudge; proximity and recovery are minor; missing data lowers
 * confidence, not quality.
 */
export const INTERVALS_PROFILE: ScoringProfile = {
  name: "intervals",
  weights: {
    execution: 0.2,
    length_fit: 0.08,
    flatness: 0.16,
    simplicity: 0.14,
    interruptions: 0.16,
    traffic: 0.12,
    surface: 0.03,
    green_context: 0.05,
    proximity: 0.06,
    recovery: 0.04,
  },
  lowConfidencePenalty: 0.12,
  params: SHARED_PARAMS,
};

/**
 * `tempo` — one sustained continuous effort, no reps. Length fit matters less
 * (you run a set time/feel, not a set distance), flatness a bit less, recovery
 * not at all; simplicity and an uninterrupted route matter more.
 */
export const TEMPO_PROFILE: ScoringProfile = {
  name: "tempo",
  weights: {
    execution: 0.12,
    length_fit: 0.05,
    flatness: 0.12,
    simplicity: 0.18,
    interruptions: 0.22,
    traffic: 0.14,
    surface: 0.03,
    green_context: 0.06,
    proximity: 0.08,
    recovery: 0,
  },
  lowConfidencePenalty: 0.12,
  params: SHARED_PARAMS,
};

export const PROFILES: Record<string, ScoringProfile> = {
  intervals: INTERVALS_PROFILE,
  tempo: TEMPO_PROFILE,
};

export const DEFAULT_PROFILE = INTERVALS_PROFILE;

export function resolveProfile(name?: string): ScoringProfile {
  if (!name) return DEFAULT_PROFILE;
  const p = PROFILES[name];
  if (!p) throw new Error(`Unknown scoring profile: ${name}`);
  return p;
}
