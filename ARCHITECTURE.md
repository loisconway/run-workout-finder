# Architecture

`run-workout-finder` helps runners find suitable **places** to run a specific
structured workout (e.g. `2 km warm-up · 5 × 800 m · 2 km cool-down`), using
open geographic data. It does **not** depend on Strava.

This document records the decisions made for **Phase 0** (scaffold) and the
shape the rest of the build follows.

---

## 1. Layering

Dependencies point inward. An outer layer may import an inner one; never the
reverse. Two layers (`analysis`, `recommend`) are **pure**: no I/O, no
framework, no UI. This is enforced in `.eslintrc.json`.

```
┌── app/ ──────────── Next.js routes + (later) React UI
│   ┌── ui/ ────────── presentational components, map controller
│   │   ┌── services/ ─ composition root, orchestration, cache
│   │   │   ┌── geo/ ── data-access ADAPTERS (Overpass, Nominatim, elevation, routing)
│   │   │   │   ┌── analysis/ ──── PURE: graph build, geometry, elevation, candidate search
│   │   │   │   │   ┌── recommend/ PURE: workout→requirements, scoring, ranking, explanation
│   │   │   │   │   │   └── core/ ─ domain types, geo maths, ports (interfaces), Result
```

- **`core/`** — the shared vocabulary. Types + small pure utilities + **ports**
  (the interfaces outer layers implement). No dependency on any other layer.
- **`analysis/` and `recommend/`** — the brain. Given data structures, they
  produce data structures. Trivial to test, trivial to reason about. They may
  import only `core/` and each other.
- **`geo/`** — every external geographic service lives behind a `core` port and
  is implemented here. Nothing above this layer ever sees a raw OSM tag or an
  HTTP response.
- **`services/`** — the composition root (`container.ts`), the geographic
  cache, and (later) request-level orchestration.
- **`app/` + `ui/`** — Next.js App Router. Route handlers are the backend seam;
  the browser never calls Overpass / elevation / AI directly.

### Why route handlers as the backend seam

Rate limits, API keys, CORS, large payloads and caching all argue for a server
hop. The app deploys as a single Next.js unit; there is no separate service.

---

## 2. Key decisions (Phase 0)

### 2.1 Route generation — build our own graph search, don't buy

The core question the product answers is *"is this a good venue for **this**
workout"* — find an ~800 m near-straight runnable stretch, an ~800 m loop, a
400 m out-and-back, a lappable circuit, a section with few crossings. A generic
routing engine's round-trip feature does not answer that.

So:

- We build our **own** normalised network + routable graph + candidate-search
  algorithms (`analysis/graph`, `analysis/candidates`).
- A hosted **routing engine stays behind `RoutingProvider`** (`core/ports`) and
  is used **only** for warm-up / cool-down routing, later. Phase 0 ships
  `UnconfiguredRoutingProvider`, which errors by design.
- **No self-hosted ORS/GraphHopper**, and **no committed hosted provider**, yet.
- The candidate search is the **highest-risk component**. Phase 1 prototypes
  `straight` + `out_and_back` search on a real neighbourhood before anything
  else is built on top.

### 2.2 The product does not optimise for loops

`RouteType = "loop" | "out_and_back" | "straight" | "repeated_circuit"`. Every
candidate carries its `type`. The recommendation engine ranks types differently
per workout (`recommend/requirements.ts` sets a best-first
`acceptableTypes` preference per step; `recommend/rank.ts` will weight it).

Example: short reps prefer `straight` → `out_and_back` → `loop`; a tempo
continuous effort prefers `loop`.

### 2.3 Data flow and caching

```
user location
  → bounding box            (core/geo: bboxAround)
  → quantised cache tile     (services/cache/geo-key: geohash-style grid + radius bucket)
  → cache hit?  ──yes──►  RunNetwork
       │ no
  → Overpass query           (geo/overpass/overpass-query — pure builder)
  → Overpass HTTP            (geo/overpass/overpass-client — OverpassGateway port)
  → normalise                (geo/overpass/normalise — pure; splits ways at junctions,
  →                           classifies tags, drops foot=no / access=private)
  → RunNetwork               (core/network — our representation, OSM-independent)
  → cache.set
  → RoutableGraph            (analysis/graph/build-graph — pure)
  → candidate search → scoring → ranking → explanation
```

The **cache key is a tile of ground at a zoom level**, not an exact query, so
nearby searches reuse data. The provider fetches and caches the whole snapped
tile (padded), guaranteeing a hit covers the caller's smaller box.

Cache is **in-memory only** in Phase 0 (`MemoryGeoCache`). `fs` / `kv` drivers
are anticipated in `env.ts` but not implemented. The point of Phase 0 is that
**OSM access is isolated behind `NetworkProvider`** — swapping public Overpass
for a self-hosted extract or a different source is a new adapter, nothing else.

### 2.4 Mapping

- **MapLibre GL** for the map UI (added in Phase 1 with the UI).
- **Vector tiles from a provider** (MapTiler / Protomaps / custom via
  `MAP_STYLE_URL`). We **deliberately do not fall back to public OSM raster
  tiles** — their usage policy forbids app-scale use. `map/style.ts` errors if
  no vector style is configured.
- The map sits behind `MapController` (`map/map-provider.ts`): viewport, route
  polylines, candidate routes, selected route, user location, move events.
- **OSM attribution is mandatory** wherever the map or any OSM-derived result
  is shown (`map/attribution.ts`, `core.OSM_ATTRIBUTION`).
- **No self-hosted tiles** at this stage.

### 2.5 Elevation is approximate, always

Terrain models are ~30 m grid and noisy. Therefore:

- `ElevationProfile.gradient` is a **band + average + uncertainty range**, never
  a single precise figure. `units.gradeBand()` buckets to
  `flat | gentle | moderate | steep`.
- Values are rounded for display (`roundElevationM` → nearest 5 m).
- `ElevationProfile.quality` is `modelled | sparse | unknown`; missing samples
  are interpolated, and short segments get a wider uncertainty band.
- We compare candidates against each other rather than making absolute claims.

### 2.6 Missing OSM data → stays unknown

`SurfaceQuality`, `TrafficExposure`, `PedestrianAccess` all have an explicit
`unknown` value. **`unknown` is never penalised** — most paths in the world
have no `surface` tag. Requirements accept `unknown` for surface and traffic
unconditionally.

**Explicit negative information is treated conservatively.** `foot=no`,
`access=private`, `access=no`, motorways → `PedestrianAccess = "no"` →
`Runnability = "disallowed"` → the edge is **dropped during normalisation** and
can never appear in a recommendation. `access=private` + `foot=yes` is allowed
(explicit permission lifts a generic restriction).

### 2.7 AI is out of the core

Phase 0 has **no AI**. The recommendation engine consumes a structured
`Workout` object and nothing else. Natural-language input (a later phase) will
be an AI adapter that produces the **same `Workout` shape**, validated by the
**same** `workout/parse-structured.ts`. The deterministic engine never imports
the AI layer.

---

## 3. Domain model (see `src/core/`)

| Type | File | Role |
|---|---|---|
| `LatLng`, `BBox`, `Path` + maths | `geo.ts` | geographic primitives |
| `Result<T,E>`, `AppError` | `result.ts` | errors across layer boundaries without `throw` |
| `GradeBand`, rounding helpers | `units.ts` | honest imprecision |
| `Workout`, `WorkoutStep`, `StepTarget` | `workout.ts` | the ONLY input to recommendation |
| `RunNetwork`, `NetworkEdge`, `Runnability`, `SurfaceQuality`, `TrafficExposure`, `PedestrianAccess` | `network.ts` | normalised, OSM-independent network |
| `RoutableGraph`, `GraphNode`, `GraphEdge` | `graph.ts` | directed graph for candidate search |
| `RouteType`, `RouteCandidate` | `candidate.ts` | a place that could serve a workout step |
| `ElevationProfile`, `RepeatabilityAnalysis` | `analysis.ts` | route-analysis outputs |
| `SpatialRequirements`, `SegmentRequirement`, `ScoreBreakdown`, `Explanation`, `RouteRecommendation`, `RouteScorer` | `recommendation.ts` | requirements + scoring + output |
| `NetworkProvider`, `OverpassGateway`, `ElevationProvider`, `Geocoder`, `RoutingProvider`, `GeoCache` | `ports.ts` | interfaces implemented by outer layers |

---

## 4. External services

| Concern | Port | Phase 0 adapter | Notes |
|---|---|---|---|
| Runnable network | `NetworkProvider` | `OsmNetworkProvider` (Overpass) | public instance; rate-limited; cache-first |
| Overpass transport | `OverpassGateway` | `OverpassClient` | POST + timeout + typed errors only |
| Elevation | `ElevationProvider` | `OpenTopoDataProvider` | expect to self-host a dataset later |
| Geocoding | `Geocoder` | `NominatimGeocoder` | forward + reverse; usage policy applies |
| Routing (warm-up/cool-down only) | `RoutingProvider` | `GraphRoutingProvider` (Dijkstra over our own `RoutableGraph`) | area-scoped, built per request by the session planner; `UnconfiguredRoutingProvider` stays the container default. A hosted vendor could replace it behind the port. |
| Map tiles | `MapController` / `resolveMapProviderConfig` | `MapLibreMapController` (MapLibre GL + MapTiler style) | vector only; style URL (with key) resolved server-side, passed to the client; key is public + domain-restricted |
| NL workout parsing | — | — (Phase ≥ 5) | Anthropic; produces `Workout`, never touches the engine |

Environment variables: see `.env.example`. Read once, validated and frozen, via
`src/config/env.ts` (server-only).

---

## 5. Testing

- **Pure-core unit tests** are the backbone: `core/geo`, `core/workout`,
  `analysis/*`, `recommend/*`, `workout/parse-structured`,
  `services/cache/*`. Deterministic, no mocks.
- **Adapter tests** parse recorded fixtures
  (`test/fixtures/overpass-sample.json`) through the pure query builder and
  normaliser. HTTP clients take an injectable `fetchImpl` for future tests.
- **Golden tests** over recorded real neighbourhoods — added once candidate
  search exists (Phase 1).
- **Component / E2E** — added with the UI (Phase ≥ 2), Testing Library +
  Playwright.
- Runner: **Vitest**. `npm run check` = typecheck + lint + test + build.

---

## 5a. Phase 1 — candidate search (implemented)

`analysis/candidates/` is the first real venue-finding pass. Pure, deterministic,
bounded. Given a `RoutableGraph`, an `anchor`, and a `SegmentRequirement` it
enumerates `straight`, `out_and_back` and `loop` candidates near the anchor.

```
seedsNearAnchor ──► straight   (walk.ts: greedy "straightest continuation")
                ├─► out_and_back (half-length outbound leg + its reverse)
                └─► loop        (out via one shortest path, back via a disjoint one)
      ──► per-type dedupe (underlying-way Jaccard) ──► provisional ordering ──► limit
```

Decisions:

- **`GraphEdge` now carries `geometry`** (plus `name` / `lit`) so candidate
  search preserves real route geometry without re-reading the network.
- **`RouteCandidate.elevation` is optional.** Candidate search is geometry-only;
  an elevation pass enriches candidates before scoring.
- Every candidate carries `startPoint` / `endPoint`, `sourceEdgeIds`, an `osm`
  summary (distinct surface / traffic / runnability / way names), and geometric
  quality signals.
- **Interruption model** (`NetworkEdge.wayKind` = `path | residential |
  through-road | unknown`, from OSM `highway`): at each interior node the search
  looks at the *roads* branching off. Roads on both sides — or one running
  straight through — mean the runner crosses traffic ⇒ `roadCrossingCount`
  (a real interruption, capped for `straight` / `out_and_back`). A road on one
  side only ⇒ `sideJunctionCount` (a turning they pass, softly penalised).
  Path-to-path junctions (e.g. inside a park) are ignored. `trafficFree` marks
  a route that never runs on or crosses a road; loop ranking strongly prefers
  it and does **not** penalise its path junctions. `junctionCount` is retained
  as a raw diagnostic only.
- Loops are **clustered by centroid** so several ways round the same park
  collapse to the simplest one.
- **Generation is permissive, ranking is separate.** The finder probes ~½, ~¾,
  ~1× and ~1¼× target unit lengths (≈ 400 / 600 / 800 / 1000 m for an 800 m
  rep); none is required to exist. The internal shortlist ordering is a
  plausibility sort only — no green / flatness weighting.
- **`WorkoutExecution`** on every candidate — the concrete ways to run ONE rep
  here (`ExecutionStrategy[]`, best-first): `direct` (run it once), `multi_lap`
  (N whole laps), `out_and_back` (out to a turnaround and back), `partial_lap`
  (part of a too-long loop). Each carries `unitRepeats`, `coveredMeters`,
  `deviationMeters`, `partialMeters`, and a quality band (`exact |
  clean-multi-lap | slight-partial | awkward-partial | too-long`).
- **`InterruptionProfile`** — `longestUninterruptedMeters` (longest stretch of
  a rep with no road / mapped crossing), plus `interruptionCount`, mean, and
  the fraction. Approximate; the point is that "2 junctions near the end" and
  "a junction every 150 m" are not treated as equivalent.
- **`RouteComplexity`** keeps the raw counts and adds `meanTurnSeverityDeg` and
  `tightestFeatureSpacingMeters` (features bunched together are worse than the
  same count spread out) plus the provisional composite.
- **Recovery** (`docs/recovery-model.md`) — modelled, not scored yet.
  `WorkoutStep.recovery?: RecoverySpec` (canonical); `translateWorkout` produces
  `SpatialRequirements.recovery: RecoveryRequirement` (time recovery →
  `needsContinuousSpaceMeters` via an assumed jog pace, flagged an estimate) and
  `cohesiveVenue`. Time-based *reps* get an estimated length (`lengthIsEstimate`).
  `RouteCandidate.recoveryHeadroomMeters` is the clean space left after one rep.
  `recovery_support` is a `deferred` scoring dimension (weight 0).
- **Green space is contextual, not a bias.** `GreenSpace` gains `access`
  (`public | restricted | unknown`); `restricted` spaces are dropped and the
  paths inside them removed at normalisation. `greenSpaceDesirability(kind)`
  gives a qualitative hint (park/rec-ground/common preferred; woodland/grassland
  neutral; cemetery discouraged). Loop ranking no longer lets park coverage
  outweigh complexity.
- **Elevation**: `ElevationGrid` (coarse lat/lng terrain grid, fetched once per
  fixture area by `npm run dev:build-elevation`). `analysis/elevation/grid.ts`
  bilinearly samples it along a path; `profileFromGrid` caps confidence at
  `sparse` and widens the uncertainty band, since the grid is coarser than a
  rep's geometry. Candidate search stays geometry-only; elevation is attached
  downstream.
## 5b. Phase 2 — recommendation scorer (implemented, provisional)

`recommend/scoring/` is the first real scorer. Transparent and configurable:

- **10 dimensions**, each a pure `(ctx) => { subScore 0–1, detail }` in
  `dimension-scorers.ts`, kept deliberately distinct: `execution` (clean way to
  run the rep) vs `length_fit` (raw route length); `simplicity` (shape) vs
  `interruptions` (flow); `traffic` (exposure) vs `interruptions`;
  `green_context` (bounded, can't rescue a poor route) vs route quality.
- **`confidence`** is separate — not a weighted dimension; it applies a bounded
  shrink to the total (missing OSM data lowers confidence, never quality).
- **Named `ScoringProfile`s** (`profiles.ts`) — `intervals` (default) and
  `tempo` — weights + per-dimension knobs, all provisional.
- `scoreCandidate` returns a `CandidateScore` with the full per-dimension
  breakdown (sub-score, weight, weighted points, detail) so every ranking is
  explainable. `recommend()` sorts and adds `reasons` + `warnings`.
- Candidates are enriched with `elevation` (from the grid) *before* scoring;
  the scorer stays pure. `docs/scoring-model.md` documents the assumptions.
- `npm run dev:recommend` runs scenarios A–E on the fixture and prints every
  breakdown; `-- --experiment` runs the strategy comparison.
- **Green space** (`GreenSpace`): the Overpass query now also pulls parks / rec
  grounds / commons / cemeteries / woods (`way` + multipolygon `relation`).
  `normalise` reconstructs the polygons and tags each network edge with the
  `greenSpaceId` it sits in (point-in-ring on the edge midpoint). Candidate
  metadata gains `greenSpace` = `{ id, name, kind, coverage }` (coverage by
  length). Loop search runs a **second, green-space-constrained pass** — for
  each park near the anchor, a loop search that may only use edges inside it — so the
  best "never leaves the park" loop is always found, and loop ranking puts
  `coverage ≥ 0.9` above generic traffic-free. Straight / out-and-back get a
  smaller bump for running through a park.
- **Legality filter holds**: edges are dropped at normalisation; candidate
  search additionally refuses `runnability === "disallowed"` / `access === "no"`.
- The search is **bounded** — loop search has an explicit budget of settled
  nodes — so a dense urban graph can never blow up.
- Loops are built *out-and-return*: from seeds spread across the search area
  (dead ends skipped), a shortest-path tree picks turnaround points by bearing ×
  distance band; the loop is the path out plus the shortest path back that may
  not reuse an outbound node or way. (2026-10-12: replaced an exhaustive cycle
  DFS that spent its whole budget on the first seed of the NW London fixture and
  returned **zero** loops, so every session was a straight / out-and-back.)
- `find-candidates.ts` also exposes `findCandidatesDetailed` returning raw
  per-type counts, used by the dev tool and the evaluation.

Validation tooling (dev-only, never bundled):

- `npm run dev:build-fixture` — Overpass (network + green space) → normalised
  `RunNetwork` fixture.
- `npm run dev:candidates` — runs the search on the fixture, writes
  `.dev-output/candidates.geojson` + a self-contained `viewer.html`, prints a
  human summary.
- Developer test location lives in `test/fixtures/real/dev-location.json`
  (gitignored, with the fixture data built from it), never imported by `src/`;
  fixture-backed tests skip when it is absent (e.g. CI).

## 5c. Phase 3 — session planning (implemented, MVP)

The product output is a **complete runnable session**, not a list of venues:

```
START → warm-up route → VENUE → N × (work · recovery) → cool-down route → END
```

- **`core/session.ts`** — `SessionPlan`: `start`, `end` (defaults to `start` —
  a session need not finish where it began), optional `warmup` / `cooldown`
  `SessionRouteLeg`s (each keeps the *requested* distance separate from the
  *routed* distance), an optional `SessionVenue`, an ordered `SessionSection[]`
  (`kind` = `warmup` / `work` / `recovery` / `cooldown`, `sequence`, `label`,
  `geometry`, `distanceMeters`, `estimatedDurationSeconds`, `distanceIsEstimate`,
  `retracesPreviousGeometry`), `totals`, and one stitched `geometry`.
- **`RoutingProvider` is now implemented** — `analysis/routing/shortest-path.ts`
  is a pure Dijkstra over the `RoutableGraph`; `geo/routing/GraphRoutingProvider`
  wraps it (nearest-node snapping + an easy-jog duration estimate) behind the
  port. `RoutePlan` gained `estimatedDurationSeconds`. No hosted vendor; the
  domain never sees the routing implementation.
- **Candidate geometry → workout geometry** — `recommend/session/assemble-session`
  (pure, sync; routes passed in) emits one `work` section per rep from
  `candidate.execution.best` (`direct` / `multi_lap` / `out_and_back` /
  `partial_lap`), and recovery sections that reuse venue ground (jog back / keep
  going round), flagged `retracesPreviousGeometry`.
- **Distance accounting is deliberate** (`docs/session-plan.md`): routed distance
  for the legs; `Σ execution.coveredMeters` for work (a 400 m loop × 2 = 800 m);
  `(reps − 1) × recovery space` for recovery; the venue line emitted once per rep
  so shared ground is never double counted.
- **Venue vs warm-up** — the venue is chosen on **interval-route score alone**
  (the best route in the search area). `services/session-planner` then routes the
  warm-up to that venue; the requested warm-up distance is not a selection
  factor (only an exact-score tie-break, and a venue no warm-up can reach is
  skipped). The fetch envelope (`SESSION_SEARCH_ENVELOPE_MARGIN_M`) is the only
  "within reach" bound — it is **not** the routed warm-up distance.
- **Diagnostic** — `npm run dev:session [-- --target 400 --reps 10 --recovery
  200m --warmup 1000 --cooldown 3000 --profile tempo]` prints the `SESSION PLAN`
  block and writes `.dev-output/session.geojson` (one labelled Feature per
  section) + a self-contained `session-viewer.html`.
- **Deferred**: warm-up / cool-down as any real selection input; padding legs to
  an exact distance; a hosted routing vendor; elevation enrichment in the HTTP
  path; recovery-geometry precision; non-interval session shapes; turn-by-turn
  cues.

## 5d. Phase 4 — the product UI (implemented, MVP)

A mobile-first page: a **structured form** (start location + rep distance / count
/ recovery / warm-up / cool-down / profile) → the **top 3 distinct session
options**, each on its own MapLibre map, browsable as a swipe carousel.

- **Backend seam** — `POST /api/session` and `GET /api/geocode` (`src/app/api/`).
  Each route is a thin Next shell over a testable core in `src/services/`
  (`handleSessionRequest`, `handleGeocodeRequest`) that takes injected
  `Services` / a `Geocoder` — no HTTP in the tested code. The browser never
  calls Overpass / Nominatim / routing directly.
- **Multi-session planning** — `planSessions` / `planSessionsFromGraph`
  (`src/services/session-planner.ts`) return `SessionPlan[]`, best-first. Venue
  order is score-only; the extra filter is **distinctness** — a candidate whose
  underlying ways overlap an already-chosen venue's by ≥ 0.35 (Jaccard) is
  skipped. `planSession` / `planSessionFromGraph` are single-result wrappers.
- **Map** — `maplibre-gl` is pinned to **v4** on purpose: v5/v6 load the
  tile-parsing Web Worker as a separate ESM module (`import.meta.url`-relative),
  which Next's webpack does not emit as an asset → the worker 404s and the map
  renders grey. v4 bundles the worker inline. `MapLibreMapController` (`src/map/`)
  implements the `MapController` port; `renderSession(plan)` draws one coloured
  line per `SessionSection`
  (solid, or dashed where `retracesPreviousGeometry`) + start/finish markers and
  fits the view. Pure GeoJSON shaping is split into `session-geojson.ts` (no
  MapLibre import, unit-tested). The style URL — MapTiler, key embedded — is
  resolved server-side by `resolveMapProviderConfig` and passed to the client as
  a prop; env stays server-only.
- **UI** (`src/ui/`, all client except the pure `build-workout.ts`) —
  `planner-app` (owns the fetch + state), `session-planner-form` (+ a geolocate /
  search start picker), `session-options-carousel` (native CSS scroll-snap, no
  library), `session-map-panel` (one map, lazy-initialised via
  `IntersectionObserver`), `session-summary`.
- **Deferred**: persistence / saving / sharing; accounts; NL input; editing a
  plan; picking the start on the map; PWA; turn-by-turn; a candidate-comparison
  or weight-tuning UI; proxying map tiles; React component / E2E test suite
  (logic is covered by pure-helper unit tests).

## 6. What Phase 0/1 deliberately does NOT include

- `repeated_circuit` candidates (short loop lapped N times).
- Real scorers beyond `length_accuracy` (the reference implementation).
- An elevation pass over candidates (flatness is required but not yet measured).
- Turn/junction *quality* weighting — counts exist, scoring of them does not.
- Hosted routing integration (warm-up / cool-down now route on our own graph —
  see § 5c).
- Any AI.
- `fs` / `kv` cache drivers; retries, request coalescing, rate-limit backoff.
- Persistence, auth, analytics, PWA.

(The UI now exists — see § 5d — but the above still hold.)

---

## 7. Known risks (carried forward)

1. **Candidate-search quality** — the core bet. Naive loop-finding produces ugly
   routes; real interval venues are often straight. Prototype early, measure.
2. **Overpass latency / rate limits** — mitigated by tile caching; may force a
   self-hosted extract sooner than expected.
3. **Elevation resolution** — 30 m grid can't confirm a specific path is "flat".
   Mitigation baked into the model (bands + uncertainty).
4. **OSM tag sparsity** — varies wildly by region; the `unknown`-is-fine rule is
   central and must not regress.
5. **Access inference** — getting `foot=no` / `access=private` right matters for
   safety and legality. Conservative by default; filtered at normalisation.
6. **Tile & geocoding usage policies** — public Nominatim / OSM tiles are not
   for production scale. Real plan needed before launch.
7. **"Repeatable / suitable" is subjective** — first scoring model is a
   heuristic; needs a user-feedback signal to tune.

---

## 8. Proposed next step

Phase 1 candidate search is implemented and validated against a real NW London
fixture (see the evaluation notes in the PR / commit). Before the production
recommendation engine:

1. Add the elevation pass over candidates (the "flat" requirement is currently
   unenforced) and fold flatness + traffic + repeatability into `rank.ts`
   alongside `length_accuracy`.
2. Tighten `straight` acceptance (min uninterrupted run length between
   junctions) and de-duplicate `out_and_back` spurs more aggressively.
3. Decide how `distanceFromAnchorMeters` gates results (currently informational).
4. Then build the mobile UI on top of a stable candidate + ranking contract.
