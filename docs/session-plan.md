# Session plan — the complete runnable workout

> Status: **implemented (MVP).** `SessionPlan` in `core/session.ts`; assembled by
> `recommend/session/assemble-session.ts`; orchestrated by
> `services/session-planner.ts`. Diagnostic: `npm run dev:session`.

## The product concept

Candidate search + scoring answer *"is this a good venue for this rep?"*. That is
not the product. The runner wants a **session they can follow on a map**:

```
START → warm-up route → VENUE → N × (work · recovery) → cool-down route → END
```

`SessionPlan` is that session: an ordered list of labelled `SessionSection`s, one
stitched geometry, honest totals.

## Model (`core/session.ts`)

| Type | Role |
|---|---|
| `SessionSection` | one leg the runner follows: `kind` (`warmup`/`work`/`recovery`/`cooldown`), `sequence`, `label`, `geometry`, `distanceMeters`, `estimatedDurationSeconds`, `distanceIsEstimate`, `retracesPreviousGeometry`, `effort?`, `repIndex?` |
| `SessionRouteLeg` | a routed warm-up / cool-down — keeps `requestedMeters` (what the workout asked) separate from `routedMeters` (what the route came out as) |
| `SessionVenue` | the chosen candidate: `type`, `unitMeters`, `repetitions`, `execution` (`ExecutionStrategy`), one-unit `path` |
| `SessionPlan` | `start`, `end` (defaults to `start`; `endIsStart`), optional `warmup`/`cooldown`/`venue`, `sections`, `totals`, `geometry`, `attribution` |

Deliberately **not** assumed: that the session finishes where it started; that
warm-up and cool-down are equal; that every workout has an interval venue (an
easy run is one long section, no `venue`).

## Distance accounting

The one rule that matters: **do not sum abstract workout distances.**

- **warm-up / cool-down** — the *routed* distance (`RoutePlan.distanceMeters`),
  never the request, never a geographic radius.
- **work** — `Σ execution.coveredMeters` over the reps. A 400 m loop run twice is
  800 m of running; an out-and-back already contains its return; a partial lap is
  the partial distance.
- **recovery** — `(reps − 1) × recovery space`. `0` for a `static` rest (time but
  no movement — excluded from `movingDistanceMeters`).
- **no double counting** — the venue polyline is emitted once per rep from
  `coveredMeters`; reps 2…N and every recovery reuse earlier ground and are
  flagged `retracesPreviousGeometry` so a renderer draws the shared line once.
- warm-up and cool-down may cover shared ground — that distance is **not**
  deduped (the runner runs both).

## Routing (`RoutingProvider` port)

Implemented by `geo/routing/GraphRoutingProvider`: Dijkstra
(`analysis/routing/shortest-path.ts`) over the same `RoutableGraph` candidate
search uses, endpoints snapped to the nearest node. Soft runnability penalties
shape the path; `distanceMeters` is always the true length;
`estimatedDurationSeconds` is an easy-jog estimate. No vendor, deterministic,
fixture-testable. Area-scoped, so the planner builds one per request rather than
wiring it into `services/container` (which keeps `UnconfiguredRoutingProvider`).
A hosted provider (ORS / GraphHopper) could replace it behind the same port.

## Venue selection vs the warm-up

The venue is chosen by **score alone** — the best interval route in the search
area (`recommend()` order). The warm-up is then routed to whatever that venue is.
The requested warm-up distance is **not** a selection factor: it only breaks a
tie between venues that scored exactly equal, and a venue no warm-up route can
reach is skipped (we could not draw its session). The interval route matters more
than hitting the warm-up distance. The search envelope is the only "within reach"
constraint.

## Deferred

- warm-up / cool-down distance or quality as any real selection input — the
  venue is picked purely on interval-route score
- padding / trimming legs to hit the requested distance precisely
- hosted routing vendor (boundary is ready)
- elevation enrichment inside the HTTP orchestrator (the dev script does it from
  the fixture grid; the scorer already tolerates a missing profile)
- recovery-geometry precision — jog-back / continue-round is a heuristic
- session shapes beyond "venue + WU/CD": fartlek, progressions, multi-venue,
  `repeated_circuit`
- turn-by-turn cues; surface / elevation along the warm-up & cool-down
- UI, map component, AI, persistence, auth
