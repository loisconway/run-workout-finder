import type { LatLng, Path } from "./geo";
import type {
  ElevationProfile,
  InterruptionProfile,
  RouteComplexity,
  WorkoutExecution,
} from "./analysis";
import type {
  Runnability,
  SurfaceQuality,
  TrafficExposure,
} from "./network";
import type { RouteGreenSpace } from "./green";

/**
 * A candidate is a specific stretch of ground that *could* serve a workout
 * step. The app does not privilege loops: a straight segment run as reps, an
 * out-and-back, or a circuit are all first-class. `type` lets the
 * recommendation engine rank them differently per workout.
 */
export type RouteType =
  | "loop" // closed circuit, run in one direction
  | "out_and_back" // run to a turnaround and return along the same line
  | "straight" // a single stretch, typically run as reps with jog-back
  | "repeated_circuit"; // short loop explicitly intended to be lapped N times

/**
 * Distinct, already-normalised OSM-derived attributes seen along a candidate.
 * These are summaries for display and ranking — the per-edge detail lives on
 * the graph. `unknown` values are kept (they are information about coverage,
 * not a defect).
 */
export interface CandidateOsmSummary {
  /** Distinct surface classes along the route. */
  surfaces: SurfaceQuality[];
  /** Distinct traffic-exposure classes along the route. */
  traffic: TrafficExposure[];
  /** Distinct runnability classes along the route. */
  runnability: Runnability[];
  /** Named ways the route uses, in first-seen order (unnamed ways omitted). */
  wayNames: string[];
  /**
   * `true` / `false` only when every edge agrees; `undefined` when the tag is
   * missing on any edge or edges disagree.
   */
  lit?: boolean;
}

export interface RouteCandidate {
  id: string;
  type: RouteType;

  /** Geometry the runner actually follows for ONE repetition of the unit. */
  path: Path;
  /** Length of one repetition, metres (approx — geographic data). */
  distanceMeters: number;

  /** First / last point of `path`. Convenience for map markers and ranking. */
  startPoint: LatLng;
  endPoint: LatLng;

  /** Graph edges traversed, in order (directed edge ids). */
  edgeIds: string[];
  /** Underlying `NetworkEdge` ids, deduped, in first-seen order. */
  sourceEdgeIds: string[];

  /**
   * For `straight` / `out_and_back`: how many reps this venue supports back to
   * back without re-covering ground awkwardly. For loops: laps available.
   */
  repeatsSupported: number;

  /**
   * Approximate terrain profile for one repetition. Populated by a later
   * elevation pass — candidate *search* is geometry-only, so this is optional
   * at this stage.
   */
  elevation?: ElevationProfile;

  /** Distinct OSM-derived attributes along the route (for display + ranking). */
  osm: CandidateOsmSummary;

  /**
   * The green space the route mostly lies within, if any. A loop with
   * `coverage` near 1 stays inside the park for its whole length.
   */
  greenSpace?: RouteGreenSpace;

  /** How the requested repetition could be physically executed on this candidate. */
  execution: WorkoutExecution;

  /** Geometric "how complicated" analysis (raw components + provisional score). */
  complexity: RouteComplexity;

  /** Longest stretch of one rep with no meaningful interruption (approximate). */
  interruption: InterruptionProfile;

  /**
   * Clean runnable space available for a recovery jog *after* one rep, without
   * a road crossing. For a loop the runner simply keeps going round, so this is
   * effectively unbounded and reported as the loop distance. For open routes it
   * is `longestUninterruptedMeters − repDistance` (0 if the rep already uses
   * all the clean space). The recommendation engine compares this to
   * `RecoveryRequirement.needsContinuousSpaceMeters` — later.
   */
  recoveryHeadroomMeters: number;

  // --- geometric quality signals (inputs to scoring) ---
  /** Number of turns sharper than ~45° along one repetition. */
  turnCount: number;
  /** Explicitly-mapped pedestrian crossing ways used (from OSM `footway=crossing`). */
  crossingCount: number;
  /** Every graph junction passed through — raw decision-point count. */
  junctionCount: number;
  /**
   * Junctions where a road actually cuts across the running line — a crossroads,
   * or a road continuing straight through. The runner has to cross traffic.
   * This is the interruption signal that matters for reps.
   */
  roadCrossingCount: number;
  /**
   * Junctions where a road joins from one side only — a turning the runner
   * passes rather than crosses. Lower interruption risk; still some uncertainty
   * (which side of the road the runner is on).
   */
  sideJunctionCount: number;
  /**
   * True when the route never runs on a road and never crosses one — e.g. a
   * loop that stays inside a park. Path-to-path junctions do not disqualify it.
   */
  trafficFree: boolean;

  /** Where this candidate sits relative to the search anchor, metres. */
  distanceFromAnchorMeters: number;
}
