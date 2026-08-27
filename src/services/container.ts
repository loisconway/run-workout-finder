import type {
  ElevationProvider,
  GeoCache,
  Geocoder,
  NetworkProvider,
  RoutingProvider,
} from "@/core";
import { getConfig } from "@/config/env";
import { MemoryGeoCache } from "./cache/memory-geo-cache";
import { OverpassClient } from "@/geo/overpass/overpass-client";
import { OsmNetworkProvider } from "@/geo/overpass/osm-network-provider";
import { OpenTopoDataProvider } from "@/geo/elevation/open-topo-data-provider";
import { NominatimGeocoder } from "@/geo/geocode/nominatim-geocoder";
import { UnconfiguredRoutingProvider } from "@/geo/routing/unconfigured-routing-provider";

/**
 * Composition root. The one place adapters are constructed and wired to config.
 * Everything else receives ports (interfaces), never concrete classes — which
 * is what keeps the analysis / recommendation code testable and swappable.
 *
 * Server-only. Instantiated once per process.
 */
export interface Services {
  cache: GeoCache;
  network: NetworkProvider;
  elevation: ElevationProvider;
  geocoder: Geocoder;
  routing: RoutingProvider;
}

let singleton: Services | undefined;

export function getServices(): Services {
  if (singleton) return singleton;
  const cfg = getConfig();

  const cache = new MemoryGeoCache();

  const overpassEndpointLabel = safeHost(cfg.osm.overpassUrl);
  const network = new OsmNetworkProvider({
    gateway: new OverpassClient({
      endpoint: cfg.osm.overpassUrl,
      userAgent: cfg.osm.userAgent,
      timeoutMs: cfg.osm.overpassTimeoutMs,
    }),
    cache,
    endpointLabel: overpassEndpointLabel,
    overpassTimeoutSeconds: Math.round(cfg.osm.overpassTimeoutMs / 1000),
    cacheTtlSeconds: cfg.cache.ttlSeconds,
  });

  const elevation = new OpenTopoDataProvider({
    baseUrl: cfg.elevation.url,
    dataset: cfg.elevation.dataset,
    userAgent: cfg.osm.userAgent,
  });

  const geocoder = new NominatimGeocoder({
    baseUrl: cfg.osm.nominatimUrl,
    userAgent: cfg.osm.userAgent,
  });

  // Phase 0: no hosted routing. The core does not need it.
  const routing = new UnconfiguredRoutingProvider();

  singleton = { cache, network, elevation, geocoder, routing };
  return singleton;
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unknown";
  }
}
