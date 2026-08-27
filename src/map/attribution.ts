import { OSM_ATTRIBUTION } from "@/core";

/**
 * Attribution strings. OSM data attribution is mandatory wherever the map or
 * any OSM-derived result is shown (ODbL). Tile providers add their own.
 */
export const MAP_ATTRIBUTION = {
  osm: OSM_ATTRIBUTION,
  maptiler: "© MapTiler",
  protomaps: "© Protomaps",
} as const;

export function attributionFor(tileProvider: string): string[] {
  const parts: string[] = [MAP_ATTRIBUTION.osm];
  if (tileProvider === "maptiler") parts.unshift(MAP_ATTRIBUTION.maptiler);
  if (tileProvider === "protomaps") parts.unshift(MAP_ATTRIBUTION.protomaps);
  return parts;
}
