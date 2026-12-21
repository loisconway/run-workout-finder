import type { BBox, LatLng } from "./geo";
import type { RunNetwork } from "./network";
import type { Path } from "./geo";
import type { Result } from "./result";

/**
 * Ports — the interfaces the application depends on. Adapters that implement
 * them live in `geo/` and `services/`. The dependency arrow points inward:
 * outer layers implement these, inner layers consume them.
 */

// --- Geographic network source (OSM today, maybe self-hosted later) ------

export interface NetworkProvider {
  /**
   * Fetch and normalise the runnable network for an area. Implementations are
   * responsible for their own upstream timeouts and for returning a typed
   * error rather than throwing on upstream failure.
   */
  fetchNetwork(bbox: BBox): Promise<Result<RunNetwork>>;
}

/** Low-level Overpass transport, separated so it can be mocked in tests. */
export interface OverpassGateway {
  query(overpassQL: string): Promise<Result<unknown>>;
}

// --- Elevation (approximate terrain) -----------------------------------

export interface ElevationSample {
  at: LatLng;
  /** Metres above sea level, or null where the model has no value. */
  elevationMeters: number | null;
}

export interface ElevationProvider {
  /** Sample elevation at each point. Order of results matches input. */
  sample(points: LatLng[]): Promise<Result<ElevationSample[]>>;
}

// --- Geocoding (place search / reverse) -------------------------------

export interface GeocodeResult {
  label: string;
  at: LatLng;
  /** Bounding box of the named feature, when the source provides one. */
  bbox?: BBox;
}

export interface Geocoder {
  search(query: string, near?: LatLng): Promise<Result<GeocodeResult[]>>;
  reverse(at: LatLng): Promise<Result<GeocodeResult | null>>;
}

// --- Routing engine (warm-up / cool-down ONLY) ------------------------
//
// Deliberately minimal and deliberately unused in Phase 0. Interval-venue
// discovery is done by our own graph search, never by this. A hosted provider
// can be slotted in later without touching the recommendation engine.

export interface RoutePlan {
  path: Path;
  distanceMeters: number;
  /**
   * Approximate time to cover the route, seconds. For warm-up / cool-down this
   * is an easy-running estimate from an assumed pace — treat as a guide.
   */
  estimatedDurationSeconds: number;
}

export interface RoutingProvider {
  /** A point-to-point running route. */
  route(from: LatLng, to: LatLng): Promise<Result<RoutePlan>>;
  /** A loop of approximately `targetMeters` starting and ending at `from`. */
  roundTrip(from: LatLng, targetMeters: number): Promise<Result<RoutePlan>>;
}

// --- Geographic cache -------------------------------------------------

export interface GeoCache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
}
