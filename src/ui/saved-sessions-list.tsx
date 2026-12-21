"use client";

import { useEffect, useState } from "react";
import type { SavedSessionSummary } from "@/core";

/**
 * "Your saved sessions" — the ones this browser saved (anonymous cookie).
 * Re-fetches whenever `refreshKey` changes (e.g. after a save).
 */
export function SavedSessionsList({ refreshKey }: { refreshKey: number }) {
  const [sessions, setSessions] = useState<SavedSessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/saved-sessions", { cache: "no-store" });
        const data = (await res.json()) as { sessions?: SavedSessionSummary[]; error?: string };
        if (cancelled) return;
        if (!res.ok) {
          setError(data.error ?? "Could not load saved sessions.");
          return;
        }
        setError(null);
        setSessions(data.sessions ?? []);
      } catch {
        if (!cancelled) setError("Could not load saved sessions.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  async function remove(id: string) {
    const res = await fetch(`/api/saved-sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok || res.status === 404) {
      setSessions((list) => list?.filter((s) => s.id !== id) ?? null);
    } else {
      setError("Could not delete that session.");
    }
  }

  if (error) return <p className="planner-error">{error}</p>;
  if (!sessions || sessions.length === 0) return null;

  return (
    <section className="saved-list" aria-labelledby="saved-list-title">
      <h2 id="saved-list-title">Your saved sessions</h2>
      <ul>
        {sessions.map((s) => (
          <li key={s.id}>
            <a href={`/s/${s.id}`}>
              <strong>{s.name}</strong>
              <span>
                {s.description} · {(s.distanceMeters / 1000).toFixed(1)} km · ~
                {Math.round(s.estimatedDurationSeconds / 60)} min
              </span>
            </a>
            <button type="button" onClick={() => remove(s.id)} aria-label={`Delete ${s.name}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
