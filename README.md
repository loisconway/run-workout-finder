# run-workout-finder

Find suitable **places** near you to run a specific structured workout —
intervals, tempo, easy — using open geographic data (OpenStreetMap + terrain
models). **No Strava dependency.**

> Status: **Phase 4 — first UI.** Candidate search, the recommendation scorer,
> `SessionPlan` assembly + graph routing, and a mobile-first page that turns a
> structured workout into the **top 3 session options on a map** are in place.
> Persistence, accounts and natural-language input are not.

## Run the app

```bash
cp .env.example .env.local
npm install
```

Then edit `.env.local`:

- **`MAP_STYLE_URL`** — required. Get a free [MapTiler](https://cloud.maptiler.com)
  key and use one of your style URLs (it embeds the key), e.g.
  `https://api.maptiler.com/maps/streets-v2/style.json?key=YOUR_KEY`. Restrict the
  key to your domain in the MapTiler dashboard. Without this the page shows a
  "map not configured" notice (the app never falls back to raster OSM tiles).
- **`OSM_HTTP_USER_AGENT`** — put a real contact string; the public Overpass /
  Nominatim endpoints require it.

```bash
npm run check   # typecheck + lint + test + build
npm run dev     # http://localhost:3000
```

The first plan for a new area takes ~10–25 s (a cold Overpass fetch); it is
cached in memory after.

## Saved sessions (database)

Any session option can be saved, named, and reopened at `/s/<id>`. Storage is
[libSQL](https://github.com/tursodatabase/libsql) via [Drizzle](https://orm.drizzle.team):

- **Locally** nothing to set up — a SQLite file is created at
  `.data/run-workout-finder.db` (gitignored) on first save.
- **Hosted** (serverless platforms have no persistent disk) — create a
  [Turso](https://turso.tech) database and set `DATABASE_URL="libsql://…"` and
  `DATABASE_AUTH_TOKEN`.
- Migrations in `drizzle/` are applied automatically on first use. After
  changing `src/services/storage/schema.ts`, run `npm run db:generate`.

**Privacy model** (there are no accounts): the browser gets an anonymous,
random, httpOnly owner cookie on its first save, and only its SHA-256 is
stored. "Your saved sessions" lists that browser's saves; only it can delete
them. Each saved session also has an unguessable share link — anyone holding
it can view the route **including its start point**. Share pages are
`noindex`, and nothing is ever listed publicly.

## Scripts

| Script | Does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` / `npm start` | production build / serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (incl. layer-purity boundary rules) |
| `npm test` / `npm run test:watch` | Vitest |
| `npm run check` | all of the above |
| `npm run db:generate` | write a migration after a schema change |
| `npm run db:studio` | browse the local database |
| `npm run dev:session` | plan one session against the NW London fixture, print it + write a viewer |
| `npm run dev:recommend` / `dev:candidates` | scorer / candidate-search diagnostics on the fixture |

## Where things live

See [`ARCHITECTURE.md`](./ARCHITECTURE.md). In short:

```
src/core/       domain types, geo maths, ports (interfaces), Result
src/analysis/   PURE — graph build, geometry, elevation profile, candidate search
src/recommend/  PURE — workout → requirements, scoring, ranking, explanation
src/geo/        data-access adapters (Overpass, Nominatim, elevation, routing)
src/services/   composition root, geographic cache, session planning, request cores,
                saved-session storage (libSQL + Drizzle, in storage/)
src/map/        map abstraction + MapLibre controller + section styling
src/ui/         React — the planner form, the 3-option swipe carousel, maps
src/config/     environment configuration
src/app/        Next.js App Router — the page, /s/[id], /api/session, /api/geocode,
                /api/saved-sessions
drizzle/        generated SQL migrations
```

`analysis/` and `recommend/` are dependency-free of I/O, framework and UI —
enforced by ESLint.

## Attribution

Map and route data © OpenStreetMap contributors (ODbL). Displayed wherever
OSM-derived data is shown.
