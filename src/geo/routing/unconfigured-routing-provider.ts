import {
  type LatLng,
  type Result,
  type RoutePlan,
  type RoutingProvider,
  appError,
  err,
} from "@/core";

/**
 * Default `RoutingProvider` for the composition root. The product's core
 * (interval-venue discovery) does NOT use routing at all; that is done by our
 * own graph search. Warm-up / cool-down routing IS implemented, by
 * `GraphRoutingProvider` (routing on our own `RoutableGraph`) — but that is
 * area-scoped and built per request by the session planner, not wired here. A
 * hosted provider (OpenRouteService / GraphHopper / self-hosted) could replace
 * it behind this same port later.
 */
export class UnconfiguredRoutingProvider implements RoutingProvider {
  async route(_from: LatLng, _to: LatLng): Promise<Result<RoutePlan>> {
    return err(
      appError("not_implemented", "No routing provider configured (not needed for core route discovery)"),
    );
  }

  async roundTrip(_from: LatLng, _targetMeters: number): Promise<Result<RoutePlan>> {
    return err(
      appError("not_implemented", "No routing provider configured (not needed for core route discovery)"),
    );
  }
}
