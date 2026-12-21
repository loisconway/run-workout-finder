import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ElevationGrid, RunNetwork } from "@/core";

/**
 * DEVELOPER-PROVIDED TEST LOCATION — NOT production configuration.
 * ---------------------------------------------------------------------------
 * The real-neighbourhood fixture is built around a location the developer
 * chooses. That location and the data fetched for it are **local only** —
 * `dev-location.json`, `*.network.json` and `*.elevation.json` in this folder
 * are gitignored and never committed. See README.md for setup.
 *
 * Nothing here may be imported from `src/`, logged, sent to analytics,
 * included in error reports, or shown in the production UI.
 *
 * When the fixture is absent (e.g. in CI or a fresh clone) the loaders return
 * empty stand-ins and tests guard on `HAS_DEV_FIXTURE` to skip.
 */
export interface DevLocation {
  /** Human label used in the dev viewer. */
  label: string;
  /** Used in fixture filenames. */
  slug: string;
  lat: number;
  lng: number;
  /** Half-width of the fixture area, metres (~2–3 km recommended). */
  radiusMeters: number;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCATION_FILE = join(HERE, "dev-location.json");

function readLocation(): DevLocation | undefined {
  if (!existsSync(LOCATION_FILE)) return undefined;
  return JSON.parse(readFileSync(LOCATION_FILE, "utf8")) as DevLocation;
}

const LOCATION = readLocation();

/** Placeholder used only so tests can be declared when the fixture is absent. */
const PLACEHOLDER: DevLocation = {
  label: "(no dev fixture)",
  slug: "none",
  lat: 0,
  lng: 0,
  radiusMeters: 0,
};

export const DEV_LOCATION: DevLocation = LOCATION ?? PLACEHOLDER;

const networkFile = () => join(HERE, `${DEV_LOCATION.slug}.network.json`);
const elevationFile = () => join(HERE, `${DEV_LOCATION.slug}.elevation.json`);

/** True when the local location + network + elevation fixture files all exist. */
export const HAS_DEV_FIXTURE: boolean =
  LOCATION !== undefined && existsSync(networkFile()) && existsSync(elevationFile());

const SETUP_HINT =
  "Copy test/fixtures/real/dev-location.example.json to dev-location.json, " +
  "then run `npm run dev:build-fixture` and `npm run dev:build-elevation`.";

/** For the fixture-building scripts: the location, or a clear error. */
export function requireDevLocation(): DevLocation {
  if (!LOCATION) throw new Error(`No dev location configured. ${SETUP_HINT}`);
  return LOCATION;
}

/** For diagnostic scripts that need the whole fixture. */
export function requireDevFixture(): void {
  if (!HAS_DEV_FIXTURE) throw new Error(`Real-neighbourhood fixture not found. ${SETUP_HINT}`);
}

const EMPTY_BBOX = { south: 0, west: 0, north: 0, east: 0 };

/**
 * Load the normalised real-neighbourhood `RunNetwork` fixture produced by
 * `npm run dev:build-fixture`. Test-only. Returns an empty network when absent.
 */
export function loadDevNetwork(): RunNetwork {
  if (!HAS_DEV_FIXTURE) {
    return {
      bbox: EMPTY_BBOX,
      nodes: [],
      edges: [],
      greenSpaces: [],
      source: "none",
      attribution: "",
      fetchedAt: 0,
    };
  }
  return JSON.parse(readFileSync(networkFile(), "utf8")) as RunNetwork;
}

/**
 * Load the coarse elevation grid for the dev area (`npm run dev:build-elevation`).
 * Test-only. Returns an empty grid when absent.
 */
export function loadDevElevationGrid(): ElevationGrid {
  if (!HAS_DEV_FIXTURE) {
    return { bbox: EMPTY_BBOX, rows: 0, cols: 0, spacingMeters: 0, elevations: [], source: "none" };
  }
  return JSON.parse(readFileSync(elevationFile(), "utf8")) as ElevationGrid;
}
