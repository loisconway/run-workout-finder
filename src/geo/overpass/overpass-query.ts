import type { BBox } from "@/core";

/**
 * Builds the Overpass QL for one area fetch: the runnable way network *plus*
 * the open green spaces (parks, rec grounds, commons, cemeteries, woods) that
 * candidate search uses to keep loops inside a park. Pure and fully testable.
 *
 * Motorways and non-physical ways are excluded up front so the normaliser has
 * less to reject.
 */

const EXCLUDED_HIGHWAY_RE =
  "motorway|motorway_link|trunk|trunk_link|construction|proposed|raceway|bus_guideway|escape";

const GREEN_LEISURE_RE =
  "^(park|recreation_ground|common|nature_reserve|dog_park|village_green)$";
const GREEN_LANDUSE_RE =
  "^(recreation_ground|meadow|forest|cemetery|grass|village_green)$";
const GREEN_NATURAL_RE = "^(wood|heath|grassland|scrub)$";

export function buildNetworkQuery(bbox: BBox, timeoutSeconds: number): string {
  const box = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
  // `out geom` gives us node-id lists (connectivity) + coordinate lists
  // (geometry) in one pass, for ways and relation members alike.
  return [
    `[out:json][timeout:${timeoutSeconds}];`,
    `(`,
    `  way["highway"]["highway"!~"${EXCLUDED_HIGHWAY_RE}"]["area"!~"yes"](${box});`,
    `  way["leisure"~"${GREEN_LEISURE_RE}"](${box});`,
    `  way["landuse"~"${GREEN_LANDUSE_RE}"](${box});`,
    `  way["natural"~"${GREEN_NATURAL_RE}"](${box});`,
    `  relation["leisure"~"${GREEN_LEISURE_RE}"](${box});`,
    `  relation["landuse"~"${GREEN_LANDUSE_RE}"](${box});`,
    `  relation["natural"~"${GREEN_NATURAL_RE}"](${box});`,
    `);`,
    `out geom;`,
  ].join("\n");
}
