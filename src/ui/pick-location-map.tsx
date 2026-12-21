"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { LatLng } from "@/core";
import { DEFAULT_MAP_CENTER, type MapProviderConfig } from "@/map/map-provider";
import { MapLibreMapController } from "@/map/maplibre-map-controller";

const REVERSE_GEOCODE_DEBOUNCE_MS = 500;
const PICK_ZOOM = 15;
/** Best-effort silent geolocation timeout — failing just leaves the default
 * center, so this can stay short. */
const LOCATE_TIMEOUT_MS = 4_000;

function coordsLabel(at: LatLng): string {
  return `Pinned location (${at.lat.toFixed(4)}, ${at.lng.toFixed(4)})`;
}

/**
 * A plain map (no session) with a pin fixed at its visual center — the user
 * pans/zooms to move the spot under the pin, then confirms it as the start.
 * Panning-a-fixed-pin (rather than dragging a marker) needs nothing from
 * `MapController` beyond what it already exposes (`setView`/`onMoveEnd`).
 */
export function PickLocationMap({
  mapConfig,
  onConfirm,
  onCancel,
}: {
  mapConfig: MapProviderConfig;
  onConfirm: (loc: { label: string; at: LatLng }) => void;
  onCancel: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<MapLibreMapController | null>(null);
  const [center, setCenter] = useState<LatLng>(DEFAULT_MAP_CENTER);
  const [label, setLabel] = useState<string>(coordsLabel(DEFAULT_MAP_CENTER));
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const controller = new MapLibreMapController(el, mapConfig, { dragPanInertia: false });
    controllerRef.current = controller;

    // Geolocation can resolve well after the user starts panning (it's given
    // up to LOCATE_TIMEOUT_MS) — and in dev, Strict Mode mounts this effect
    // twice, so a stale geolocation call from the first mount can still land
    // after the second's cleanup. Guard on this effect's own `cancelled`, and
    // act through the closure's own `controller` rather than the shared ref,
    // so a stale instance can never reach into the live one.
    let cancelled = false;
    let panned = false;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled || panned) return;
          const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          controller.setView({ center: here, zoom: PICK_ZOOM });
          setCenter(here);
        },
        () => {
          // Silent — the default center is a fine starting point to pan from.
        },
        { timeout: LOCATE_TIMEOUT_MS },
      );
    }

    // `moveend` also fires on a plain resize. Only a real change of center is a
    // new pick — otherwise a layout change re-geocodes, the label changes, the
    // layout changes again… and the map resizes under the user's finger.
    const unsubscribe = controller.onMoveEnd((view) => {
      setCenter((prev) => {
        if (
          Math.abs(prev.lat - view.center.lat) < 1e-7 &&
          Math.abs(prev.lng - view.center.lng) < 1e-7
        ) {
          return prev;
        }
        panned = true;
        return view.center;
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
      controller.destroy();
      controllerRef.current = null;
    };
  }, [mapConfig]);

  useEffect(() => {
    let cancelled = false;
    setResolving(true);
    const timer = setTimeout(() => {
      fetch(`/api/geocode?lat=${center.lat}&lng=${center.lng}`)
        .then((r) => r.json())
        .then((data: { result?: { label: string } | null }) => {
          if (cancelled) return;
          setLabel(data.result?.label ?? coordsLabel(center));
        })
        .catch(() => {
          if (!cancelled) setLabel(coordsLabel(center));
        })
        .finally(() => {
          if (!cancelled) setResolving(false);
        });
    }, REVERSE_GEOCODE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [center]);

  return (
    <div className="form-pick">
      <div className="form-pick-map" ref={containerRef} aria-label="Pick a start on the map" />
      <div className="form-pick-pin" aria-hidden />
      <div className="form-pick-footer">
        <p className="form-hint">{resolving ? "Locating…" : label}</p>
        <div className="form-inline">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" onClick={() => onConfirm({ label, at: center })}>
            Set start here
          </button>
        </div>
      </div>
    </div>
  );
}
