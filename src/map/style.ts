import type { Result } from "@/core";
import { appError, err, ok } from "@/core";
import { getConfig } from "@/config/env";
import { attributionFor } from "./attribution";
import type { MapProviderConfig } from "./map-provider";

/**
 * Resolve the map provider config from environment. Fails loudly if no vector
 * style is configured — we deliberately do NOT fall back to public OSM raster
 * tiles (their usage policy forbids app-scale use).
 */
export function resolveMapProviderConfig(): Result<MapProviderConfig> {
  const { map } = getConfig();

  if (!map.styleUrl) {
    return err(
      appError(
        "invalid_input",
        "MAP_STYLE_URL is not set. Configure a vector-tile style (MapTiler / Protomaps / custom). Raster OSM tiles are not an option.",
      ),
    );
  }

  return ok({
    tileProvider: map.tileProvider,
    styleUrl: map.styleUrl,
    attribution: attributionFor(map.tileProvider),
  });
}
