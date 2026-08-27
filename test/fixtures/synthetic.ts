import type {
  GreenSpace,
  GreenSpaceKind,
  LatLng,
  NetworkEdge,
  NetworkNode,
  PedestrianAccess,
  Path,
  RunNetwork,
  Runnability,
  SurfaceQuality,
  TrafficExposure,
  WayKind,
} from "@/core";
import { bboxContains, pathLengthMeters, pointInRing, ringAreaSqM } from "@/core";
import { buildGraph } from "@/analysis/graph/build-graph";

/**
 * Small, hand-built networks for deterministic candidate-search unit tests.
 * Coordinates are laid out on a local metre grid around a fixed origin so
 * distances are predictable.
 */

const ORIGIN: LatLng = { lat: 51.5, lng: -0.1 };
const M_PER_DEG_LAT = 111_132;
const M_PER_DEG_LNG = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

/** A point `east` / `north` metres from the origin. */
export function pt(east: number, north: number): LatLng {
  return {
    lat: ORIGIN.lat + north / M_PER_DEG_LAT,
    lng: ORIGIN.lng + east / M_PER_DEG_LNG,
  };
}

export interface EdgeSpec {
  from: string;
  to: string;
  /** Extra shape points between the endpoints (metre coords). */
  via?: LatLng[];
  oneway?: boolean;
  runnability?: Runnability;
  wayKind?: WayKind;
  surface?: SurfaceQuality;
  traffic?: TrafficExposure;
  access?: PedestrianAccess;
  isCrossing?: boolean;
  name?: string;
  lit?: boolean;
}

export interface GreenSpaceSpec {
  id?: string;
  name?: string;
  kind?: GreenSpaceKind;
  access?: "public" | "restricted" | "unknown";
  /** Outer ring as metre coords (use `pt`). */
  ring: Path;
}

export interface NetworkSpec {
  nodes: Record<string, LatLng>;
  edges: EdgeSpec[];
  greenSpaces?: GreenSpaceSpec[];
}

function toGreenSpace(spec: GreenSpaceSpec, i: number): GreenSpace {
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const p of spec.ring) {
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
  }
  return {
    id: spec.id ?? `green:${i}`,
    ...(spec.name ? { name: spec.name } : {}),
    kind: spec.kind ?? "park",
    access: spec.access ?? "public",
    rings: [spec.ring],
    bbox: { south, west, north, east },
    areaSqM: Math.round(ringAreaSqM(spec.ring)),
  };
}

export function buildSyntheticNetwork(spec: NetworkSpec): RunNetwork {
  const nodes: NetworkNode[] = Object.entries(spec.nodes).map(([id, at]) => ({
    id,
    at,
  }));

  const greenSpaces = (spec.greenSpaces ?? []).map(toGreenSpace);
  const greenSpaceAt = (p: LatLng): string | undefined =>
    greenSpaces.find(
      (g) => bboxContains(g.bbox, p) && g.rings.some((r) => pointInRing(p, r)),
    )?.id;

  const edges: NetworkEdge[] = spec.edges.map((e, i) => {
    const geometry = [
      spec.nodes[e.from]!,
      ...(e.via ?? []),
      spec.nodes[e.to]!,
    ];
    const mid = geometry[Math.floor(geometry.length / 2)]!;
    const greenSpaceId = greenSpaceAt(mid);
    return {
      id: `e${i}`,
      fromNodeId: e.from,
      toNodeId: e.to,
      geometry,
      lengthMeters: pathLengthMeters(geometry),
      oneway: e.oneway ?? false,
      runnability: e.runnability ?? "good",
      wayKind: e.wayKind ?? "path",
      surface: e.surface ?? "unknown",
      traffic: e.traffic ?? "low",
      access: e.access ?? "unknown",
      isCrossing: e.isCrossing ?? false,
      ...(e.lit === undefined ? {} : { lit: e.lit }),
      ...(e.name === undefined ? {} : { name: e.name }),
      ...(greenSpaceId === undefined ? {} : { greenSpaceId }),
    };
  });

  return {
    bbox: { south: 51.49, west: -0.11, north: 51.51, east: -0.09 },
    nodes,
    edges,
    greenSpaces,
    source: "synthetic",
    attribution: "© OpenStreetMap contributors",
    fetchedAt: 0,
  };
}

export function buildSyntheticGraph(spec: NetworkSpec) {
  return buildGraph(buildSyntheticNetwork(spec));
}

// --- ready-made topologies -------------------------------------------------

/**
 * A `cols × rows` street grid with `spacing` metres between intersections.
 * Node ids are `n{col}_{row}`. A full row is `(cols-1) * spacing` long; one
 * block loop is `4 * spacing`.
 */
export function gridSpec(
  cols: number,
  rows: number,
  spacing: number,
  wayKind: WayKind = "path",
): NetworkSpec {
  const nodes: Record<string, LatLng> = {};
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      nodes[`n${c}_${r}`] = pt(c * spacing, r * spacing);
    }
  }
  const edges: EdgeSpec[] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (c + 1 < cols) edges.push({ from: `n${c}_${r}`, to: `n${c + 1}_${r}`, name: `row ${r}`, wayKind });
      if (r + 1 < rows) edges.push({ from: `n${c}_${r}`, to: `n${c}_${r + 1}`, name: `col ${c}`, wayKind });
    }
  }
  return { nodes, edges };
}

/** A single straight street: `segments` edges of `segLen` m, ids `s0..s{n}`. */
export function straightSpec(segments: number, segLen: number): NetworkSpec {
  const nodes: Record<string, LatLng> = {};
  const edges: EdgeSpec[] = [];
  for (let i = 0; i <= segments; i++) nodes[`s${i}`] = pt(i * segLen, 0);
  for (let i = 0; i < segments; i++) {
    edges.push({ from: `s${i}`, to: `s${i + 1}`, name: "High Street" });
  }
  return { nodes, edges };
}

/** A straight street ending in a dead end — a natural out-and-back turnaround. */
export function culDeSacSpec(segments: number, segLen: number): NetworkSpec {
  return straightSpec(segments, segLen);
}
