// Client-only. Imports `maplibre-gl`, which touches browser globals — only
// import this from `"use client"` components.
import {
  Map as MlMap,
  Marker,
  type GeoJSONSource,
  type LngLatBoundsLike,
} from "maplibre-gl";
import type { BBox, LatLng, SessionPlan } from "@/core";
import {
  DEFAULT_MAP_CENTER,
  type MapController,
  type MapProviderConfig,
  type MapViewState,
  type RouteLayer,
  type RouteLayerKind,
} from "./map-provider";
import { SECTION_COLOUR } from "./section-style";
import { lineFeature, pathBBox, sessionFeatureCollection } from "./session-geojson";

const SESSION_SOURCE = "rwf-session";
const SESSION_SOLID_LAYER = "rwf-session-solid";
const SESSION_DASH_LAYER = "rwf-session-dash";
const ROUTE_SOURCE = (kind: RouteLayerKind) => `rwf-route-${kind}`;
const ROUTE_LAYER = (kind: RouteLayerKind) => `rwf-route-${kind}-line`;

const KIND_COLOUR_MATCH: unknown[] = [
  "match",
  ["get", "kind"],
  "warmup",
  SECTION_COLOUR.warmup,
  "work",
  SECTION_COLOUR.work,
  "recovery",
  SECTION_COLOUR.recovery,
  "cooldown",
  SECTION_COLOUR.cooldown,
  "#888888",
];

/**
 * `MapController` backed by MapLibre GL + a vendor vector style (MapTiler in
 * MVP). The rest of the app talks only to the port — swapping the tile provider
 * or the GL library is a change here and nowhere else.
 */
export class MapLibreMapController implements MapController {
  readonly attribution: string[];
  private readonly map: MlMap;
  private ready = false;
  private userMarker: Marker | null = null;
  private sessionMarkers: Marker[] = [];
  private readonly moveHandlers = new Set<(v: MapViewState) => void>();
  private readonly errorHandlers = new Set<(message: string) => void>();

  constructor(
    container: HTMLElement,
    config: MapProviderConfig,
    options?: { dragPanInertia?: boolean },
  ) {
    this.attribution = config.attribution;
    this.map = new MlMap({
      container,
      style: config.styleUrl,
      center: [DEFAULT_MAP_CENTER.lng, DEFAULT_MAP_CENTER.lat],
      zoom: 11,
      attributionControl: { compact: true, customAttribution: config.attribution },
      // Default inertia can fling the view well past where the user actually
      // released the drag — fine for casually exploring a route, wrong for a
      // "the pin marks exactly where you let go" picker. `maxSpeed: 0` clamps
      // the computed fling velocity to zero (a valid, zero-duration ease) —
      // `deceleration: 0` looks equivalent but divides by zero internally
      // (duration = amount / (deceleration * linearity)) and breaks the map.
      dragPan: options?.dragPanInertia === false ? { maxSpeed: 0 } : true,
    });
    this.map.on("load", () => {
      this.ready = true;
      // The container may have gained its real size after construction
      // (flex / carousel layout); make sure the GL canvas matches.
      this.map.resize();
    });
    this.map.on("error", (e) => {
      // MapLibre logs these already, but surface them for the panel too.
      const message = (e as { error?: { message?: string } }).error?.message ?? "map error";
      for (const h of this.errorHandlers) h(message);
    });
    this.map.on("moveend", () => {
      const v = this.getView();
      for (const h of this.moveHandlers) h(v);
    });
  }

  private whenReady(fn: () => void): void {
    if (this.ready || this.map.isStyleLoaded()) fn();
    else this.map.once("load", fn);
  }

  // --- session rendering ----------------------------------------------

  renderSession(plan: SessionPlan): void {
    const data = sessionFeatureCollection(plan);
    this.whenReady(() => {
      const existing = this.map.getSource(SESSION_SOURCE) as GeoJSONSource | undefined;
      if (existing) {
        existing.setData(data);
      } else {
        this.map.addSource(SESSION_SOURCE, { type: "geojson", data });
        this.map.addLayer({
          id: SESSION_SOLID_LAYER,
          type: "line",
          source: SESSION_SOURCE,
          filter: ["!=", ["get", "retraces"], true],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": KIND_COLOUR_MATCH as never, "line-width": 5 },
        });
        this.map.addLayer({
          id: SESSION_DASH_LAYER,
          type: "line",
          source: SESSION_SOURCE,
          filter: ["==", ["get", "retraces"], true],
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: {
            "line-color": KIND_COLOUR_MATCH as never,
            "line-width": 4,
            "line-dasharray": [1, 1.6],
          },
        });
      }

      for (const m of this.sessionMarkers) m.remove();
      this.sessionMarkers = [];
      this.sessionMarkers.push(this.marker(plan.start, "#111827"));
      if (!plan.endIsStart) this.sessionMarkers.push(this.marker(plan.end, "#065f46"));
      for (const m of this.sessionMarkers) m.addTo(this.map);

      const bbox = pathBBox(plan.geometry);
      if (bbox) this.fitBounds(bbox);
    });
  }

  private marker(at: LatLng, colour: string): Marker {
    return new Marker({ color: colour }).setLngLat([at.lng, at.lat]);
  }

  // --- generic route layers (for later candidate browsing) -----------

  setRoutes(kind: RouteLayerKind, routes: RouteLayer[]): void {
    const data = {
      type: "FeatureCollection" as const,
      features: routes.map((r) => lineFeature(r.path, { id: r.id, kind: r.kind })),
    };
    this.whenReady(() => {
      const src = this.map.getSource(ROUTE_SOURCE(kind)) as GeoJSONSource | undefined;
      if (src) {
        src.setData(data);
        return;
      }
      this.map.addSource(ROUTE_SOURCE(kind), { type: "geojson", data });
      this.map.addLayer({
        id: ROUTE_LAYER(kind),
        type: "line",
        source: ROUTE_SOURCE(kind),
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": kind === "selected" ? "#dc2626" : "#6366f1",
          "line-width": kind === "selected" ? 5 : 3,
          "line-opacity": kind === "candidate" ? 0.6 : 0.9,
        },
      });
    });
  }

  clearRoutes(kind?: RouteLayerKind): void {
    const kinds: RouteLayerKind[] = kind
      ? [kind]
      : ["candidate", "selected", "warmup", "cooldown"];
    this.whenReady(() => {
      for (const k of kinds) {
        if (this.map.getLayer(ROUTE_LAYER(k))) this.map.removeLayer(ROUTE_LAYER(k));
        if (this.map.getSource(ROUTE_SOURCE(k))) this.map.removeSource(ROUTE_SOURCE(k));
      }
    });
  }

  // --- viewport ------------------------------------------------------

  setView(view: Partial<MapViewState>): void {
    this.map.jumpTo({
      ...(view.center ? { center: [view.center.lng, view.center.lat] } : {}),
      ...(view.zoom !== undefined ? { zoom: view.zoom } : {}),
    });
  }

  getView(): MapViewState {
    const c = this.map.getCenter();
    const b = this.map.getBounds();
    return {
      center: { lat: c.lat, lng: c.lng },
      zoom: this.map.getZoom(),
      bbox: { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() },
    };
  }

  setUserLocation(at: LatLng | null): void {
    if (!at) {
      this.userMarker?.remove();
      this.userMarker = null;
      return;
    }
    if (!this.userMarker) this.userMarker = new Marker({ color: "#2563eb" });
    this.userMarker.setLngLat([at.lng, at.lat]).addTo(this.map);
  }

  fitBounds(bbox: BBox): void {
    const bounds: LngLatBoundsLike = [
      [bbox.west, bbox.south],
      [bbox.east, bbox.north],
    ];
    this.map.fitBounds(bounds, { padding: 48, duration: 300, maxZoom: 16 });
  }

  onMoveEnd(handler: (view: MapViewState) => void): () => void {
    this.moveHandlers.add(handler);
    return () => this.moveHandlers.delete(handler);
  }

  /** Notified when the style / tiles fail to load (e.g. a bad MapTiler key). */
  onError(handler: (message: string) => void): () => void {
    this.errorHandlers.add(handler);
    return () => this.errorHandlers.delete(handler);
  }

  /** MapLibre needs this after its container changes size (carousel slides). */
  resize(): void {
    this.map.resize();
  }

  destroy(): void {
    this.moveHandlers.clear();
    this.errorHandlers.clear();
    for (const m of this.sessionMarkers) m.remove();
    this.userMarker?.remove();
    this.map.remove();
  }
}
