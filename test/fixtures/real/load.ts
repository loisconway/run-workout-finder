import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RunNetwork } from "@/core";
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

export { DEV_LOCATION };
