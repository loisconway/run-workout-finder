# run-workout-finder

Find suitable **places** near you to run a specific structured workout —
intervals, tempo, easy — using open geographic data (OpenStreetMap + terrain
models). **No Strava dependency.**

> Status: **Phase 0 — scaffold only.** Domain model, geographic data-access
> layer, graph/recommendation types and test infrastructure are in place.
> Route discovery and UI are not implemented yet.

## Getting started

```bash
cp .env.example .env.local   # then edit as needed
npm install
npm run check                # typecheck + lint + test + build
npm run dev                  # http://localhost:3000
```

## Scripts

| Script | Does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` / `npm start` | production build / serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (incl. layer-purity boundary rules) |
| `npm test` / `npm run test:watch` | Vitest |
| `npm run check` | all of the above |

## Where things live

See [`ARCHITECTURE.md`](./ARCHITECTURE.md). In short:

```
src/core/       domain types, geo maths, ports (interfaces), Result
src/analysis/   PURE — graph build, geometry, elevation profile, candidate search
src/recommend/  PURE — workout → requirements, scoring, ranking, explanation
src/geo/        data-access adapters (Overpass, Nominatim, elevation, routing)
src/services/   composition root + geographic cache
src/map/        map abstraction (MapLibre controller lands in Phase 1)
src/config/     environment configuration
src/app/        Next.js App Router (UI lands in Phase 1)
```

`analysis/` and `recommend/` are dependency-free of I/O, framework and UI —
enforced by ESLint.

## Attribution

Map and route data © OpenStreetMap contributors (ODbL). Displayed wherever
OSM-derived data is shown.
