import type { LatLng, Path } from "./geo";
import { haversineMeters, pathLengthMeters } from "./geo";
import type { RouteType } from "./candidate";
import type { ExecutionStrategy } from "./analysis";
import type { Workout } from "./workout";

/**
 * `SessionPlan` — a complete runnable workout, not a list of interval venues.
 *
 * A session is an ordered sequence of `SessionSection`s the runner follows on a
 * map:
 *
 *   START → warm-up route → venue → N × (work · recovery) → cool-down route → END
 *
 * Deliberately does NOT assume the session finishes where it started, that
 * warm-up and cool-down are equal, or that every workout has an interval venue
 * (an easy run is just one long section). Produced by
 * `recommend/session/assemble-session` from a scored `RouteCandidate` plus
 * pre-computed warm-up / cool-down routes.
 */

export type SessionSectionKind = "warmup" | "work" | "recovery" | "cooldown";

/** Coarse effort label for a section, for map colouring / display. */
export type SessionEffort =
  | "hard"
  | "tempo"
  | "steady"
  | "easy"
  | "jog"
  | "walk";

export interface SessionSection {
  kind: SessionSectionKind;
  /** 0-based order across the whole session. Contiguous. */
  sequence: number;
  /** Human label, e.g. "Warm-up", "Rep 3 of 5", "Recovery 2", "Cool-down". */
  label: string;
  /** The polyline the runner follows for THIS section. */
  geometry: Path;
  /** What the runner actually covers here, metres. */
  distanceMeters: number;
  estimatedDurationSeconds: number;
  /**
   * True when `distanceMeters` rests on an assumed pace — a time-based rep or a
   * time-based recovery. Downstream should not over-trust it.
   */
  distanceIsEstimate: boolean;
  /**
   * True when `geometry` reuses ground already drawn by an earlier section
   * (jogging back along a straight, extra laps of a loop, recovery on the rep
   * line). The distance is still counted; a renderer should not double-weight
   * the shared line.
   */
  retracesPreviousGeometry: boolean;
  /** Present for `work` / `recovery` sections. */
  effort?: SessionEffort;
  /** 1-based repetition index for `work` / `recovery` sections. */
  repIndex?: number;
}

/**
 * A routed warm-up or cool-down. `requestedMeters` is what the workout asked
 * for; `routedMeters` is what the actual runnable route came out as — the two
 * are reported separately and never conflated (a 2 km request is "reach a venue
 * by ~2 km of route", not a 2 km radius).
 */
export interface SessionRouteLeg {
  requestedMeters: number;
  routedMeters: number;
  estimatedDurationSeconds: number;
  geometry: Path;
  from: LatLng;
  to: LatLng;
}

export interface SessionVenue {
  candidateId: string;
  type: RouteType;
  /** One lap / one straight length, metres. */
  unitMeters: number;
  repetitions: number;
  /** The chosen way to run one rep here (`candidate.execution.best`). */
  execution: ExecutionStrategy;
  /** Geometry of one unit of the venue. */
  path: Path;
  greenSpaceName?: string;
}

export interface SessionTotals {
  /** Everything the runner runs, metres. */
  distanceMeters: number;
  /** Excludes `static` rests, metres. */
  movingDistanceMeters: number;
  estimatedDurationSeconds: number;
  /** True when any component distance is pace-derived (a time-based step). */
  distanceHasEstimates: boolean;
}

export interface SessionPlan {
  /** Echoed for display. Does not affect assembly. */
  workout: Workout;
  start: LatLng;
  end: LatLng;
  endIsStart: boolean;
  warmup?: SessionRouteLeg;
  cooldown?: SessionRouteLeg;
  /** Absent for workouts with no interval venue (e.g. an easy run). */
  venue?: SessionVenue;
  /** Ordered, contiguous, complete. */
  sections: SessionSection[];
  totals: SessionTotals;
  /** The whole session stitched into one polyline, for a single-line render. */
  geometry: Path;
  /** Always includes OSM attribution. */
  attribution: string;
}

// --- pure helpers --------------------------------------------------------

/**
 * Concatenate polylines into one, dropping a leading vertex that coincides
 * (within `toleranceM`) with the running tail — the path-level analogue of
 * `stitchGeometry` in `analysis/candidates/shared`.
 */
export function stitchPaths(paths: Path[], toleranceM = 1): Path {
  const out: Path = [];
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const p = path[i]!;
      const tail = out[out.length - 1];
      if (i === 0 && tail && haversineMeters(tail, p) <= toleranceM) continue;
      out.push(p);
    }
  }
  return out;
}

/** Roll `sections` up into `SessionTotals`. A zero-distance section is a static
 *  rest — it contributes time but not movement. */
export function sessionTotals(sections: SessionSection[]): SessionTotals {
  let distanceMeters = 0;
  let movingDistanceMeters = 0;
  let estimatedDurationSeconds = 0;
  let distanceHasEstimates = false;
  for (const s of sections) {
    distanceMeters += s.distanceMeters;
    movingDistanceMeters += s.distanceMeters > 0 ? s.distanceMeters : 0;
    estimatedDurationSeconds += s.estimatedDurationSeconds;
    if (s.distanceIsEstimate) distanceHasEstimates = true;
  }
  return {
    distanceMeters: Math.round(distanceMeters),
    movingDistanceMeters: Math.round(movingDistanceMeters),
    estimatedDurationSeconds: Math.round(estimatedDurationSeconds),
    distanceHasEstimates,
  };
}

/** Total length of a session's stitched geometry, metres. Convenience. */
export function sessionGeometryMeters(plan: SessionPlan): number {
  return Math.round(pathLengthMeters(plan.geometry));
}
