import { APP_NAME } from "@/core/constants";

/**
 * Phase 0 placeholder. The real mobile-first UI is built in Phase 1 on top of
 * the domain types and data-access layer established here.
 */
export default function HomePage() {
  return (
    <main style={{ padding: "2rem", maxWidth: "36rem", margin: "0 auto" }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 700 }}>{APP_NAME}</h1>
      <p style={{ marginTop: "0.75rem", opacity: 0.8 }}>
        Phase 0 scaffold. Domain model, geographic data-access layer, graph and
        recommendation types, and testing infrastructure are in place. Route
        discovery and UI are not implemented yet — see <code>ARCHITECTURE.md</code>.
      </p>
    </main>
  );
}
