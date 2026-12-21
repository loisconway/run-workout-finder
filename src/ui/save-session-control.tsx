"use client";

import { useState } from "react";
import type { SavedSession, SessionPlan } from "@/core";

type State =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "saved"; id: string }
  | { status: "error"; message: string };

/**
 * Save one session option, then offer its share link. Saved sessions belong to
 * this browser (an anonymous cookie) and to anyone given the link.
 */
export function SaveSessionControl({
  session,
  onSaved,
}: {
  session: SessionPlan;
  onSaved?: (saved: SavedSession) => void;
}) {
  const [name, setName] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const [copied, setCopied] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setState({ status: "saving" });
    try {
      const res = await fetch("/api/saved-sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan: session, ...(name.trim() ? { name } : {}) }),
      });
      const data = (await res.json()) as { session?: SavedSession; error?: string };
      if (!res.ok || !data.session) {
        setState({ status: "error", message: data.error ?? "Saving failed." });
        return;
      }
      setState({ status: "saved", id: data.session.id });
      onSaved?.(data.session);
    } catch {
      setState({ status: "error", message: "Network error — not saved." });
    }
  }

  if (state.status === "saved") {
    const href = `/s/${state.id}`;
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(new URL(href, window.location.origin).toString());
        setCopied(true);
      } catch {
        setCopied(false);
      }
    };
    return (
      <div className="save-session save-session-done">
        <span>Saved.</span>
        <a href={href}>Open</a>
        <button type="button" onClick={copy}>
          {copied ? "Link copied" : "Copy share link"}
        </button>
        <span className="form-hint">Anyone with the link can see this route and its start point.</span>
      </div>
    );
  }

  return (
    <form className="save-session" onSubmit={save}>
      <input
        type="text"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        placeholder="Name (optional)"
        aria-label="Session name"
      />
      <button type="submit" disabled={state.status === "saving"}>
        {state.status === "saving" ? "Saving…" : "Save session"}
      </button>
      {state.status === "error" && <span className="planner-error">{state.message}</span>}
    </form>
  );
}
