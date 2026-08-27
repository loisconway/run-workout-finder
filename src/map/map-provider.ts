import type { BBox, LatLng, Path } from "@/core";

/**
 * A thin abstraction over the map so the UI never imports a vendor SDK
 * directly. The concrete implementation (MapLibre GL + a vector-tile style)
 * lands with the UI in Phase 1 as `MapLibreMapController`.
 *
 * Kept small on purpose — only what the product needs:
 *  mobile viewport, route polylines, candidate routes, a selected route,
 *  the user's location, and map-movement events.
 */

export interface MapViewState {
  center: LatLng;
  zoom: number;
  bbox: BBox;
}

export type RouteLayerKind = "candidate" | "selected" | "warmup" | "cooldown";

export interface RouteLayer {
  id: string;
  kind: RouteLayerKind;
  path: Path;
}

export interface MapController {
  /** Resolve the MapLibre style URL + attribution for the configured provider. */
  readonly attribution: string[];

  setView(view: Partial<MapViewState>): void;
  getView(): MapViewState;

  /** Replace all route layers of a given kind. */
  setRoutes(kind: RouteLayerKind, routes: RouteLayer[]): void;
  clearRoutes(kind?: RouteLayerKind): void;

  /** Show / move the user-location marker. Pass null to hide it. */
  setUserLocation(at: LatLng | null): void;

  /** Fit the viewport to a bbox with sensible mobile padding. */
  fitBounds(bbox: BBox): void;

  /** Fires after the user pans/zooms (debounced by the implementation). */
  onMoveEnd(handler: (view: MapViewState) => void): () => void;

  destroy(): void;
}

/** Everything the UI needs to instantiate a map, resolved from config. */
export interface MapProviderConfig {
  tileProvider: string;
  styleUrl: string;
  attribution: string[];
}
