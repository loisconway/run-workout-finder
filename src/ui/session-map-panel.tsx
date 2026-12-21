"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { SessionPlan } from "@/core";
import type { MapProviderConfig } from "@/map/map-provider";
import { MapLibreMapController } from "@/map/maplibre-map-controller";

/**
 * One MapLibre map showing one session option. Created lazily — only once the
 * panel is on/near screen — so a 3-option carousel does not spin up three GL
 * contexts at once. A `ResizeObserver` keeps the GL canvas matched to the
 * container as the carousel lays out.
 */
export function SessionMapPanel({
  session,
  mapConfig,
  active,
}: {
  session: SessionPlan;
  mapConfig: MapProviderConfig;
  active: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<MapLibreMapController | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const init = () => {
      if (controllerRef.current) return;
      const controller = new MapLibreMapController(el, mapConfig);
      controller.onError((message) => setFailed(message));
      controller.renderSession(session);
      controllerRef.current = controller;
    };

    // Init as soon as the panel has any on-screen presence; the observer covers
    // slides that start off-screen.
    const rect = el.getBoundingClientRect();
    const onScreen =
      rect.bottom > -300 &&
      rect.top < window.innerHeight + 300 &&
      rect.right > -300 &&
      rect.left < window.innerWidth + 300;
    if (onScreen) init();

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          init();
          io.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    if (!controllerRef.current) io.observe(el);

    const ro = new ResizeObserver(() => controllerRef.current?.resize());
    ro.observe(el);

    return () => {
      io.disconnect();
      ro.disconnect();
      controllerRef.current?.destroy();
      controllerRef.current = null;
    };
  }, [session, mapConfig]);

  useEffect(() => {
    if (active) controllerRef.current?.resize();
  }, [active]);

  return (
    <div className="map-panel" ref={containerRef} aria-label="Session route map">
      {failed && (
        <p className="map-panel-error">
          Map tiles failed to load — check <code>MAP_STYLE_URL</code> / your MapTiler
          key. ({failed})
        </p>
      )}
    </div>
  );
}
