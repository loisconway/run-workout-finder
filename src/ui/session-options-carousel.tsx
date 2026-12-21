"use client";

import { useRef, useState } from "react";
import type { SessionPlan } from "@/core";
import type { MapProviderConfig } from "@/map/map-provider";
import { SessionMapPanel } from "./session-map-panel";
import { SessionSummary } from "./session-summary";
import { SaveSessionControl } from "./save-session-control";

/**
 * The 3 session options as a horizontal, swipeable strip — one full map per
 * option (native CSS scroll-snap, no carousel library). Dots + arrows mirror
 * the swipe.
 */
export function SessionOptionsCarousel({
  sessions,
  mapConfig,
  onSaved,
}: {
  sessions: SessionPlan[];
  mapConfig: MapProviderConfig;
  onSaved?: () => void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  function go(index: number) {
    const clamped = Math.max(0, Math.min(sessions.length - 1, index));
    const strip = stripRef.current;
    if (strip) strip.scrollTo({ left: clamped * strip.clientWidth, behavior: "smooth" });
    setActive(clamped);
  }

  function onScroll() {
    const strip = stripRef.current;
    if (!strip) return;
    const next = Math.round(strip.scrollLeft / strip.clientWidth);
    if (next !== active) setActive(next);
  }

  return (
    <section className="carousel" aria-roledescription="carousel">
      <header className="carousel-head">
        <button
          type="button"
          onClick={() => go(active - 1)}
          disabled={active === 0}
          aria-label="Previous option"
        >
          ‹
        </button>
        <span>
          Option {active + 1} of {sessions.length}
        </span>
        <button
          type="button"
          onClick={() => go(active + 1)}
          disabled={active === sessions.length - 1}
          aria-label="Next option"
        >
          ›
        </button>
      </header>

      <div className="carousel-strip" ref={stripRef} onScroll={onScroll}>
        {sessions.map((session, i) => (
          <article className="carousel-slide" key={i} aria-label={`Option ${i + 1}`}>
            <SessionMapPanel session={session} mapConfig={mapConfig} active={i === active} />
            <SaveSessionControl session={session} {...(onSaved ? { onSaved } : {})} />
            <SessionSummary session={session} />
          </article>
        ))}
      </div>

      <div className="carousel-dots">
        {sessions.map((_, i) => (
          <button
            type="button"
            key={i}
            className={i === active ? "dot dot-on" : "dot"}
            onClick={() => go(i)}
            aria-label={`Go to option ${i + 1}`}
            aria-current={i === active}
          />
        ))}
      </div>
    </section>
  );
}
