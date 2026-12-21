import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { resolveMapProviderConfig } from "@/map/style";
import { getSessionStore } from "@/services/container";
import { handleGetSession } from "@/services/saved-sessions-request";
import { SessionMapPanel } from "@/ui/session-map-panel";
import { SessionSummary } from "@/ui/session-summary";

/**
 * A saved session, viewable by anyone holding its link. A plan's start point
 * may be near someone's home, so the page is never indexed.
 */

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

// Shared between generateMetadata and the page within one request.
const load = cache(async (id: string) => handleGetSession(getSessionStore(), id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const found = await load(id);
  return {
    title: found.ok ? `${found.value.name} · Run Workout Finder` : "Saved session",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function SavedSessionPage({ params }: Props) {
  const { id } = await params;
  const found = await load(id);
  if (!found.ok) {
    if (found.error.kind === "not_found") notFound();
    throw new Error(found.error.message);
  }
  const saved = found.value;
  const mapConfig = resolveMapProviderConfig();

  return (
    <main className="app">
      <header className="app-header">
        <p>
          <Link href="/">← Plan a session</Link>
        </p>
        <h1>{saved.name}</h1>
        <p>
          {saved.description} · saved{" "}
          {new Date(saved.createdAt).toLocaleDateString("en-GB", { dateStyle: "medium" })}
        </p>
      </header>

      <article className="saved-view">
        {mapConfig.ok ? (
          <SessionMapPanel session={saved.plan} mapConfig={mapConfig.value} active />
        ) : (
          <p className="notice">The map is not configured ({mapConfig.error.message}).</p>
        )}
        <SessionSummary session={saved.plan} />
      </article>
    </main>
  );
}
