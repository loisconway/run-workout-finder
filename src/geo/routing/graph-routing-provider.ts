import {
  type LatLng,
  type Result,
  type RoutableGraph,
  type RoutePlan,
  type RoutingProvider,
  ASSUMED_JOG_PACE_SEC_PER_KM,
  appError,
  err,
  ok,
} from "@/core";
import { routeOnGraph, snapToNode } from "@/analysis/routing";

/**
 * `RoutingProvider` implemented against our own `RoutableGraph` — the same
 * normalised network candidate search uses. No hosted vendor, no API key,
 * deterministic and fixture-testable.
 *
 * It is **area-scoped**: constructed with the graph for the neighbourhood being
 * planned, so the session planner builds one per request rather than wiring it
 * into the composition root. A hosted provider (ORS / GraphHopper) could be
 * dropped in behind the `RoutingProvider` port with no change to callers.
 *
 * Used only for warm-up / cool-down routing. `estimatedDurationSeconds` is an
 * easy-running estimate from `ASSUMED_JOG_PACE_SEC_PER_KM`.
 */
export interface GraphRoutingProviderOptions {
  graph: RoutableGraph;
  /** Pace used for the duration estimate, seconds per km. Default: easy jog. */
  paceSecPerKm?: number;
  /** Reject a route whose start/end is further than this from any node, metres. */
  maxSnapMeters?: number;
}

export class GraphRoutingProvider implements RoutingProvider {
  private readonly graph: RoutableGraph;
  private readonly paceSecPerKm: number;
  private readonly maxSnapMeters: number;

  constructor(options: GraphRoutingProviderOptions) {
    this.graph = options.graph;
    this.paceSecPerKm = options.paceSecPerKm ?? ASSUMED_JOG_PACE_SEC_PER_KM;
    this.maxSnapMeters = options.maxSnapMeters ?? 400;
  }

  async route(from: LatLng, to: LatLng): Promise<Result<RoutePlan>> {
    const fromSnap = snapToNode(this.graph, from);
    const toSnap = snapToNode(this.graph, to);
    if (!fromSnap || !toSnap) {
      return err(appError("not_found", "no graph nodes to route between"));
    }
    if (fromSnap.snapMeters > this.maxSnapMeters || toSnap.snapMeters > this.maxSnapMeters) {
      return err(
        appError(
          "not_found",
          `route endpoint too far from the runnable network ` +
            `(${Math.max(fromSnap.snapMeters, toSnap.snapMeters)} m)`,
        ),
      );
    }

    const routed = routeOnGraph(this.graph, fromSnap.nodeId, toSnap.nodeId);
    if (!routed.ok) return routed;

    const { path, distanceMeters } = routed.value;
    return ok({
      path,
      distanceMeters,
      estimatedDurationSeconds: Math.round((distanceMeters / 1000) * this.paceSecPerKm),
    });
  }

  async roundTrip(_from: LatLng, _targetMeters: number): Promise<Result<RoutePlan>> {
    return err(
      appError(
        "not_implemented",
        "GraphRoutingProvider.roundTrip is not implemented (not needed for session planning yet)",
      ),
    );
  }
}
