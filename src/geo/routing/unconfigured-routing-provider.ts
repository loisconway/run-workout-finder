import {
  type LatLng,
  type Result,
  type RoutePlan,
  type RoutingProvider,
  appError,
  err,
} from "@/core";

/**
 * Placeholder `RoutingProvider`. Phase 0 ships the interface but no hosted
 * integration — the product's core (interval-venue discovery) does NOT use
 * routing at all; that is done by our own graph search. A real provider
 * (OpenRouteService / GraphHopper / self-hosted) is slotted in later, only for
 * warm-up and cool-down routing.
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
