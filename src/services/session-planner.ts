import {
  type ElevationGrid,
  type LatLng,
  type Result,
  type RoutableGraph,
  type RouteCandidate,
  type RoutePlan,
  type SessionPlan,
  type Workout,
  SESSION_SEARCH_ENVELOPE_MARGIN_M,
  appError,
  bboxAround,
  err,
  haversineMeters,
  ok,
} from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";
import { findCandidates } from "@/analysis/candidates";
import { profileFromGrid } from "@/analysis/elevation/grid";
import { translateWorkout } from "@/recommend/requirements";
import { recommend } from "@/recommend/recommend";
import { assembleSession } from "@/recommend/session/assemble-session";
import { GraphRoutingProvider } from "@/geo/routing/graph-routing-provider";
import type { Services } from "./container";

/**
 * Session planning — assemble complete runnable `SessionPlan`s (warm-up → venue
 * → reps/recovery → cool-down) from a start location and a workout.
 *
 * The product returns the **top few distinct options** so the runner can browse
 * them. Venue order is by score alone (the best interval route in the search
 * area first); the only extra filter is distinctness — a candidate that reuses
 * ground already used by a higher-ranked option is skipped. The warm-up is then
 * simply routed to each chosen venue; its distance is not a selection factor.
 *
 * Routing is on our own `RoutableGraph` via `GraphRoutingProvider`, which is
 * **area-scoped** and built here per request (`services/container` keeps
 * `UnconfiguredRoutingProvider` as the process-wide default).
 */

export interface PlanSessionArgs {
  workout: Workout;
  start: LatLng;
  /** Optional distinct finish. Defaults to `start`. */
  end?: LatLng;
  /** Scoring profile name (`intervals` default, `tempo`, …). */
  profile?: string;
}

export interface PlanSessionsFromGraphInput extends PlanSessionArgs {
  graph: RoutableGraph;
  /** Optional terrain grid; when present, candidates are elevation-enriched. */
  elevationGrid?: ElevationGrid;
  /** How many distinct session options to return. Default 3. */
  count?: number;
}

export type PlanSessionFromGraphInput = Omit<PlanSessionsFromGraphInput, "count">;

/** Two venues are "the same place" when their underlying ways overlap a lot. */
const VENUE_OVERLAP_THRESHOLD = 0.35;

function venueOverlap(a: RouteCandidate, b: RouteCandidate): number {
  const set = new Set(a.sourceEdgeIds);
  let inter = 0;
  for (const id of b.sourceEdgeIds) if (set.has(id)) inter++;
  const union = set.size + b.sourceEdgeIds.length - inter;
  return union === 0 ? 0 : inter / union;
}

/** Distinct from every already-accepted venue (different ground, not adjacent). */
function isDistinctVenue(candidate: RouteCandidate, accepted: RouteCandidate[]): boolean {
  for (const a of accepted) {
    if (venueOverlap(a, candidate) >= VENUE_OVERLAP_THRESHOLD) return false;
    // Near-identical start on heavily-overlapping ground is caught above; a
    // small extra guard for two spurs off the same point.
    if (
      haversineMeters(a.startPoint, candidate.startPoint) <= 30 &&
      venueOverlap(a, candidate) >= 0.15
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Plan the top `count` distinct session options against an already-built graph.
 * Shared by the HTTP entry point and the `dev:session` diagnostic (which
 * supplies the fixture graph + grid). Best option first.
 */
export async function planSessionsFromGraph(
  input: PlanSessionsFromGraphInput,
): Promise<Result<SessionPlan[]>> {
  const { graph, workout, start } = input;
  const count = Math.max(1, input.count ?? 3);
  const spatial = translateWorkout(workout, { anchor: start });
  if (!spatial.primarySegment) {
    return err(
      appError("invalid_input", "workout has no interval / continuous step to build a venue for"),
    );
  }

  let candidates = findCandidates({
    graph,
    requirement: spatial.primarySegment,
    anchor: start,
    limit: 60,
  });
  if (input.elevationGrid) {
    const grid = input.elevationGrid;
    candidates = candidates.map((c) => ({ ...c, elevation: profileFromGrid(c.path, grid) }));
  }

  const ranked = recommend(candidates, spatial, {
    profile: input.profile,
    limit: Math.max(12, count * 4),
  });
  if (ranked.length === 0) {
    return err(appError("not_found", "no suitable venue found near the start"));
  }

  const routing = new GraphRoutingProvider({ graph });
  const acceptedVenues: RouteCandidate[] = [];
  const plans: SessionPlan[] = [];

  for (const r of ranked) {
    if (plans.length >= count) break;
    const candidate = r.candidate;
    if (!isDistinctVenue(candidate, acceptedVenues)) continue;

    let warmupRoute: RoutePlan | undefined;
    if (spatial.warmupMeters > 0) {
      const routed = await routing.route(start, candidate.startPoint);
      if (!routed.ok) continue; // can't draw a warm-up to it — skip this venue
      warmupRoute = routed.value;
    }

    let cooldownRoute: RoutePlan | undefined;
    if (spatial.cooldownMeters > 0) {
      const routed = await routing.route(candidate.endPoint, input.end ?? start);
      if (routed.ok) cooldownRoute = routed.value;
    }

    const assembled = assembleSession({
      workout,
      spatial,
      start,
      ...(input.end ? { end: input.end } : {}),
      candidate,
      ...(warmupRoute ? { warmupRoute } : {}),
      ...(cooldownRoute ? { cooldownRoute } : {}),
      attribution: graph.attribution,
    });
    if (!assembled.ok) continue;

    acceptedVenues.push(candidate);
    plans.push(assembled.value);
  }

  if (plans.length === 0) {
    return err(appError("not_found", "no venue reachable by a runnable warm-up route"));
  }
  return ok(plans);
}

/** Single best session against an already-built graph. */
export async function planSessionFromGraph(
  input: PlanSessionFromGraphInput,
): Promise<Result<SessionPlan>> {
  const res = await planSessionsFromGraph({ ...input, count: 1 });
  return res.ok ? ok(res.value[0]!) : res;
}

async function fetchAreaGraph(
  services: Services,
  args: PlanSessionArgs,
): Promise<Result<RoutableGraph>> {
  const spatial = translateWorkout(args.workout, { anchor: args.start });
  const envelopeRadius =
    spatial.searchRadiusMeters +
    spatial.warmupMeters +
    spatial.cooldownMeters +
    SESSION_SEARCH_ENVELOPE_MARGIN_M;

  const network = await services.network.fetchNetwork(bboxAround(args.start, envelopeRadius));
  if (!network.ok) return network;
  return ok(buildGraph(network.value));
}

/**
 * HTTP entry point: fetch the network for a discovery envelope around the start,
 * build the graph, then plan up to `count` options (default 3). The envelope
 * bounds candidate discovery and warm-up / cool-down routing — it is NOT the
 * routed warm-up distance.
 */
export async function planSessions(
  services: Services,
  args: PlanSessionArgs,
  opts: { count?: number } = {},
): Promise<Result<SessionPlan[]>> {
  const graph = await fetchAreaGraph(services, args);
  if (!graph.ok) return graph;
  return planSessionsFromGraph({
    ...args,
    graph: graph.value,
    ...(opts.count ? { count: opts.count } : {}),
  });
}

/** Single best session over a freshly-fetched area. */
export async function planSession(
  services: Services,
  args: PlanSessionArgs,
): Promise<Result<SessionPlan>> {
  const res = await planSessions(services, args, { count: 1 });
  return res.ok ? ok(res.value[0]!) : res;
}
