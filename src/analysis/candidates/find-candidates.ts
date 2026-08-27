import type { RoutableGraph, RouteCandidate, SegmentRequirement } from "@/core";

/**
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │  HIGHEST-RISK COMPONENT — NOT IMPLEMENTED IN PHASE 0                      │
 * │                                                                         │
 * │  This is where the product lives or dies: given a routable graph and a  │
 * │  SegmentRequirement (e.g. "≈800 m, flat, repeatable"), enumerate         │
 * │  candidate venues of every RouteType:                                    │
 * │    - straight        : longest near-straight runnable chain of ~target   │
 * │    - out_and_back     : half-length spur, run there-and-back             │
 * │    - loop             : minimal cycle through the graph of ~target       │
 * │    - repeated_circuit : short loop meant to be lapped N times            │
 * │                                                                         │
 * │  Phase 1: prototype `straight` + `out_and_back` first, on a real         │
 * │  neighbourhood, and measure quality before going further.                │
 * └─────────────────────────────────────────────────────────────────────────┘
 */
export interface FindCandidatesInput {
  graph: RoutableGraph;
  requirement: SegmentRequirement;
  /** Node ids near the search anchor to seed the search from. */
  seedNodeIds: string[];
  /** Hard cap on candidates returned. */
  limit: number;
}

export function findCandidates(_input: FindCandidatesInput): RouteCandidate[] {
  // Intentionally empty. See the banner above. Kept as a typed seam so the
  // recommendation pipeline and its tests can be built against it now.
  return [];
}
