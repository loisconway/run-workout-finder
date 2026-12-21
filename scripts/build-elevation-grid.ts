/**
 * Dev tool: fetch a coarse elevation grid for the developer test area and write
 * it next to the network fixture, so candidate diagnostics have real terrain
 * data deterministically and offline.
 *
 *   npm run dev:build-elevation
 *
 * Dev-only, never bundled. Uses the same Open-Topo-Data adapter the app would.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ElevationGrid, LatLng } from "@/core";
import { bboxAround } from "@/core";
import { OpenTopoDataProvider } from "@/geo/elevation/open-topo-data-provider";
import { requireDevLocation } from "../test/fixtures/real/load";

const DEV_LOCATION = requireDevLocation();

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures", "real");
const SPACING_M = 120;

async function main(): Promise<void> {
  const bbox = bboxAround({ lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng }, DEV_LOCATION.radiusMeters);

  const heightM = (bbox.north - bbox.south) * 111_132;
  const widthM =
    (bbox.east - bbox.west) * 111_320 * Math.cos((DEV_LOCATION.lat * Math.PI) / 180);
  const rows = Math.max(2, Math.round(heightM / SPACING_M) + 1);
  const cols = Math.max(2, Math.round(widthM / SPACING_M) + 1);

  const points: LatLng[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      points.push({
        lat: bbox.south + ((bbox.north - bbox.south) * r) / (rows - 1),
        lng: bbox.west + ((bbox.east - bbox.west) * c) / (cols - 1),
      });
    }
  }

  const dataset = process.env["ELEVATION_DATASET"] ?? "aster30m";
  const provider = new OpenTopoDataProvider({
    baseUrl: process.env["ELEVATION_URL"] ?? "https://api.opentopodata.org/v1",
    dataset,
    userAgent:
      process.env["OSM_HTTP_USER_AGENT"] ??
      "run-workout-finder-dev/0.1 (elevation grid builder)",
    batchSize: 100,
    minIntervalMs: 1100, // public Open-Topo-Data allows ~1 request/second
  });

  console.log(`Fetching ${points.length} elevation samples (${rows}×${cols}, ~${SPACING_M} m)…`);
  const result = await provider.sample(points);
  if (!result.ok) throw new Error(`${result.error.kind}: ${result.error.message}`);

  const grid: ElevationGrid = {
    bbox,
    rows,
    cols,
    spacingMeters: SPACING_M,
    elevations: result.value.map((s) =>
      s.elevationMeters === null ? null : Math.round(s.elevationMeters * 10) / 10,
    ),
    source: `opentopodata:${dataset}`,
  };

  mkdirSync(OUT_DIR, { recursive: true });
  const outFile = join(OUT_DIR, `${DEV_LOCATION.slug}.elevation.json`);
  writeFileSync(outFile, JSON.stringify(grid) + "\n");

  const known = grid.elevations.filter((e): e is number => e !== null);
  console.log(`  samples known : ${known.length}/${grid.elevations.length}`);
  console.log(`  elevation range: ${Math.min(...known)}–${Math.max(...known)} m`);
  console.log(`  written        : ${outFile}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
