/**
 * Dev tool: fetch real OSM data around the developer test location and write a
 * normalised `RunNetwork` fixture the candidate-search tests and the
 * candidate-search dev tool both consume.
 *
 *   npm run dev:build-fixture              # fetch from Overpass
 *   npm run dev:build-fixture -- --raw <file.json>   # use a saved response
 *
 * The location comes from test/fixtures/real/dev-location.json (gitignored). This script is
 * dev-only and is never bundled into the app.
 */
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bboxAround, bboxContains } from "@/core";
import { buildNetworkQuery } from "@/geo/overpass/overpass-query";
import { normaliseOverpass } from "@/geo/overpass/normalise";
import { requireDevLocation } from "../test/fixtures/real/load";

const DEV_LOCATION = requireDevLocation();

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "..", "test", "fixtures", "real");
const OVERPASS_URL =
  process.env["OSM_OVERPASS_URL"] ?? "https://overpass-api.de/api/interpreter";
const USER_AGENT =
  process.env["OSM_HTTP_USER_AGENT"] ??
  "run-workout-finder-dev/0.1 (candidate-search fixture builder)";

async function main(): Promise<void> {
  const { lat, lng, radiusMeters, slug, label } = DEV_LOCATION;
  const bbox = bboxAround({ lat, lng }, radiusMeters);
  const ql = buildNetworkQuery(bbox, 90);

  const rawArgIndex = process.argv.indexOf("--raw");
  let raw: unknown;
  if (rawArgIndex !== -1) {
    const file = process.argv[rawArgIndex + 1]!;
    console.log(`Reading saved Overpass response: ${file}`);
    raw = JSON.parse(readFileSync(file, "utf8"));
  } else {
    console.log(`Fetching ${OVERPASS_URL}`);
    console.log(ql);
    const res = await fetch(OVERPASS_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": USER_AGENT,
      },
      body: new URLSearchParams({ data: ql }).toString(),
    });
    if (!res.ok) {
      throw new Error(`Overpass ${res.status}: ${await res.text()}`);
    }
    raw = await res.json();
  }

  const result = normaliseOverpass(raw, bbox, `overpass:${new URL(OVERPASS_URL).host}`);
  if (!result.ok) {
    throw new Error(`normalise failed: ${result.error.kind} ${result.error.message}`);
  }
  const network = result.value;

  // A saved response may cover a larger area than the current radius (or the
  // Overpass bbox query returns ways that poke outside it). Clip to the bbox:
  // keep an edge if either endpoint is inside, then keep only reachable nodes.
  const nodeInside = new Map(network.nodes.map((n) => [n.id, bboxContains(bbox, n.at)]));
  network.edges = network.edges.filter(
    (e) => nodeInside.get(e.fromNodeId) || nodeInside.get(e.toNodeId),
  );
  const referenced = new Set<string>();
  for (const e of network.edges) {
    referenced.add(e.fromNodeId);
    referenced.add(e.toNodeId);
  }
  network.nodes = network.nodes.filter((n) => referenced.has(n.id));

  // Drop green spaces that don't touch the clip box.
  network.greenSpaces = network.greenSpaces.filter(
    (g) =>
      g.bbox.west <= bbox.east &&
      g.bbox.east >= bbox.west &&
      g.bbox.south <= bbox.north &&
      g.bbox.north >= bbox.south,
  );

  // Round coordinates — well beyond what running routes need — to keep the
  // committed fixture lean. Edge geometry to ~0.1 m, green rings to ~1 m.
  const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;
  const r5 = (n: number): number => Math.round(n * 1e5) / 1e5;
  for (const node of network.nodes) {
    node.at = { lat: r6(node.at.lat), lng: r6(node.at.lng) };
  }
  for (const edge of network.edges) {
    edge.geometry = edge.geometry.map((p) => ({ lat: r6(p.lat), lng: r6(p.lng) }));
    edge.lengthMeters = Math.round(edge.lengthMeters * 100) / 100;
  }
  for (const g of network.greenSpaces) {
    g.rings = g.rings.map((ring) => ring.map((p) => ({ lat: r5(p.lat), lng: r5(p.lng) })));
    g.bbox = {
      south: r5(g.bbox.south),
      west: r5(g.bbox.west),
      north: r5(g.bbox.north),
      east: r5(g.bbox.east),
    };
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const outFile = join(OUT_DIR, `${slug}.network.json`);
  writeFileSync(outFile, JSON.stringify(network) + "\n");

  const totalKm =
    network.edges.reduce((m, e) => m + e.lengthMeters, 0) / 1000;
  const namedParks = network.greenSpaces
    .filter((g) => g.name)
    .map((g) => g.name)
    .slice(0, 12);
  console.log(`\n${label}`);
  console.log(`  center           ${lat}, ${lng}  (radius ${radiusMeters} m)`);
  console.log(`  nodes            ${network.nodes.length}`);
  console.log(`  edges            ${network.edges.length}`);
  console.log(`  green spaces     ${network.greenSpaces.length}`);
  console.log(`  total way length ${totalKm.toFixed(1)} km`);
  console.log(`  named parks      ${namedParks.join(", ")}`);
  console.log(`  written          ${outFile}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
