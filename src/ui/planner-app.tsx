"use client";

import { useState } from "react";
import type { LatLng, SessionPlan } from "@/core";
import type { MapProviderConfig } from "@/map/map-provider";
import { SessionPlannerForm } from "./session-planner-form";
import { SessionOptionsCarousel } from "./session-options-carousel";
import { SavedSessionsList } from "./saved-sessions-list";
import { buildWorkoutInput, type WorkoutFormValues } from "./build-workout";

interface SessionApiResponse {
  sessions?: SessionPlan[];
  error?: string;
}

/**
 * The whole planner UI: the form, the 3-option carousel, then this browser's
 * saved sessions. Owns the request
 * to `/api/session` and its loading / error state.
 */
export function PlannerApp({ mapConfig }: { mapConfig: MapProviderConfig }) {
  const [sessions, setSessions] = useState<SessionPlan[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedVersion, setSavedVersion] = useState(0);

  async function plan(start: LatLng, values: WorkoutFormValues) {
    setLoading(true);
    setError(null);
    setSessions(null);
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          start,
          profile: values.profile,
          workout: buildWorkoutInput(values),
        }),
      });
      const data = (await res.json()) as SessionApiResponse;
      if (!res.ok) {
        setError(data.error ?? "Planning failed.");
        return;
      }
      setSessions(data.sessions ?? []);
    } catch {
      setError("Network error — is the dev server running?");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="planner">
      <SessionPlannerForm mapConfig={mapConfig} onSubmit={plan} loading={loading} />

      {error && <p className="planner-error">{error}</p>}

      {sessions && sessions.length > 0 && (
        <SessionOptionsCarousel
          sessions={sessions}
          mapConfig={mapConfig}
          onSaved={() => setSavedVersion((v) => v + 1)}
        />
      )}
      {sessions && sessions.length === 0 && !error && (
        <p className="planner-empty">No routable options found near there. Try a different start or a shorter warm-up.</p>
      )}

      <SavedSessionsList refreshKey={savedVersion} />
    </div>
  );
}
