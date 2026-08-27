import type { LatLng, Path } from "./geo";
import type { ElevationProfile } from "./analysis";
import type {
  Runnability,
  SurfaceQuality,
  TrafficExposure,
} from "./network";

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

  // --- geometric quality signals (inputs to scoring) ---
  /** Number of turns sharper than ~45° along one repetition. */
  turnCount: number;
  /** Number of road crossings along one repetition. */
  crossingCount: number;
  /** Number of graph junctions passed through (decision points). */
  junctionCount: number;

  /** Where this candidate sits relative to the search anchor, metres. */
  distanceFromAnchorMeters: number;
}
