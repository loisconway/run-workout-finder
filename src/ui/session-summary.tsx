import type { SessionPlan } from "@/core";
import { SECTION_COLOUR } from "@/map/section-style";

function km(metres: number): string {
  return `${(metres / 1000).toFixed(2)} km`;
}

/** Text breakdown of one session option, shown under its map. */
export function SessionSummary({ session }: { session: SessionPlan }) {
  const { totals, venue, warmup, cooldown } = session;
  return (
    <div className="summary">
      <div className="summary-headline">
        <strong>{(totals.distanceMeters / 1000).toFixed(1)} km</strong>
        <span>~{Math.round(totals.estimatedDurationSeconds / 60)} min</span>
        {totals.distanceHasEstimates && <span className="summary-tag">estimated</span>}
      </div>

      {venue && (
        <p className="summary-venue">
          <span className="chip" style={{ background: SECTION_COLOUR.work }} />
          {venue.type.replace(/_/g, "-")} · {venue.unitMeters} m — {venue.execution.summary}
          {venue.greenSpaceName ? ` · ${venue.greenSpaceName}` : ""}
        </p>
      )}

      <div className="summary-legs">
        {warmup && (
          <span>
            Warm-up {km(warmup.routedMeters)}{" "}
            <i>(asked {km(warmup.requestedMeters)})</i>
          </span>
        )}
        {cooldown && (
          <span>
            Cool-down {km(cooldown.routedMeters)}{" "}
            <i>(asked {km(cooldown.requestedMeters)})</i>
          </span>
        )}
      </div>

      <ol className="summary-sections">
        {session.sections.map((s) => (
          <li key={s.sequence}>
            <span className="chip" style={{ background: SECTION_COLOUR[s.kind] }} />
            <span className="summary-section-label">{s.label}</span>
            <span className="summary-section-dist">
              {s.distanceMeters} m
              {s.distanceIsEstimate ? " est" : ""}
              {s.retracesPreviousGeometry ? " ↩" : ""}
            </span>
          </li>
        ))}
      </ol>

      <p className="summary-attribution">{session.attribution}</p>
    </div>
  );
}
