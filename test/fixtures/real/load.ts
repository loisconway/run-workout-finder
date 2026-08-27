import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ElevationGrid, RunNetwork } from "@/core";
import { DEV_LOCATION } from "./dev-location";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Load the normalised real-neighbourhood `RunNetwork` fixture produced by
 * `npm run dev:build-fixture`. Test-only.
 */
export function loadDevNetwork(): RunNetwork {
  const file = join(HERE, `${DEV_LOCATION.slug}.network.json`);
  return JSON.parse(readFileSync(file, "utf8")) as RunNetwork;
}

/**
 * Load the coarse elevation grid for the dev area (`npm run dev:build-elevation`).
 * Test-only.
 */
export function loadDevElevationGrid(): ElevationGrid {
  const file = join(HERE, `${DEV_LOCATION.slug}.elevation.json`);
  return JSON.parse(readFileSync(file, "utf8")) as ElevationGrid;
}

export { DEV_LOCATION };
