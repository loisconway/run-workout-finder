import type { Path } from "./geo";
import type { ElevationProfile } from "./analysis";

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

export interface RouteCandidate {
  id: string;
  type: RouteType;

  /** Geometry the runner actually follows for ONE repetition of the unit. */
  path: Path;
  /** Length of one repetition, metres (approx — geographic data). */
  distanceMeters: number;

  /** Graph edges traversed, in order (directed edge ids). */
  edgeIds: string[];

  /**
   * For `straight` / `out_and_back`: how many reps this venue supports back to
   * back without re-covering ground awkwardly. For loops: laps available.
   */
  repeatsSupported: number;

  /** Approximate terrain profile for one repetition. */
  elevation: ElevationProfile;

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
