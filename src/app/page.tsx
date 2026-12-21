import { APP_NAME } from "@/core/constants";
import { resolveMapProviderConfig } from "@/map/style";
import { PlannerApp } from "@/ui/planner-app";

/**
 * The product: enter a structured workout + a start location, get the top 3
 * distinct session options, each on its own map.
 *
 * Server component — resolves the (server-only) map config and hands the client
 * app just the style URL + attribution it needs.
 */
export default function HomePage() {
  const mapConfig = resolveMapProviderConfig();

  return (
    <main className="app">
      <header className="app-header">
        <h1>{APP_NAME}</h1>
        <p>Structured workout → a complete session you can follow on a map.</p>
      </header>

      {mapConfig.ok ? (
        <PlannerApp mapConfig={mapConfig.value} />
      ) : (
        <div className="notice">
          <p>The map is not configured.</p>
          <p>{mapConfig.error.message}</p>
          <p>
            Copy <code>.env.example</code> to <code>.env.local</code> and set{" "}
            <code>MAP_STYLE_URL</code> to a MapLibre vector style (e.g. a MapTiler
            style URL, which includes your key).
          </p>
        </div>
      )}
    </main>
  );
}
