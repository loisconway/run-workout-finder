import {
  type BBox,
  type GeoCache,
  type NetworkProvider,
  type OverpassGateway,
  type Result,
  type RunNetwork,
  isOk,
} from "@/core";
import { type GeoTile, geoTileForBBox } from "@/services/cache/geo-key";
import { bboxAround } from "@/core";
import { buildNetworkQuery } from "./overpass-query";
import { normaliseOverpass } from "./normalise";

export interface OsmNetworkProviderOptions {
  gateway: OverpassGateway;
  cache: GeoCache;
  endpointLabel: string; // for provenance, e.g. "overpass-api.de"
  overpassTimeoutSeconds: number;
  cacheTtlSeconds: number;
}

/**
 * The default `NetworkProvider`. Composes:
 *   bbox → quantised cache tile → (cache hit) | (in-flight hit) | (Overpass query → normalise) → cache
 *
 * Concurrent requests landing on the same tile before the first completes
 * share one Overpass query instead of each firing their own — the public
 * instance is rate-limited, so a burst of requests over the same area (e.g.
 * several people planning sessions near each other) shouldn't multiply load.
 *
 * Everything OSM-specific is contained here and in its siblings. To swap in a
 * self-hosted extract or a different source later, implement `NetworkProvider`
 * afresh — nothing downstream changes.
 */
export class OsmNetworkProvider implements NetworkProvider {
  private readonly inFlight = new Map<string, Promise<Result<RunNetwork>>>();

  constructor(private readonly opts: OsmNetworkProviderOptions) {}

  async fetchNetwork(bbox: BBox): Promise<Result<RunNetwork>> {
    const tile = geoTileForBBox(bbox);

    const cached = await this.opts.cache.get<RunNetwork>(tile.key);
    if (cached) return { ok: true, value: cached };

    const existing = this.inFlight.get(tile.key);
    if (existing) return existing;

    const pending = this.fetchAndCache(tile).finally(() => this.inFlight.delete(tile.key));
    this.inFlight.set(tile.key, pending);
    return pending;
  }

  private async fetchAndCache(tile: GeoTile): Promise<Result<RunNetwork>> {
    // Fetch the whole snapped tile, not just the caller's box, so neighbouring
    // requests reuse it.
    const tileBBox = bboxAround(tile.center, tile.radiusMeters);
    const ql = buildNetworkQuery(tileBBox, this.opts.overpassTimeoutSeconds);

    const raw = await this.opts.gateway.query(ql);
    if (!isOk(raw)) return raw;

    const normalised = normaliseOverpass(
      raw.value,
      tileBBox,
      `overpass:${this.opts.endpointLabel}`,
    );
    if (!isOk(normalised)) return normalised;

    await this.opts.cache.set(tile.key, normalised.value, this.opts.cacheTtlSeconds);
    return normalised;
  }
}
