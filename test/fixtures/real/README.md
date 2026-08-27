# Real-neighbourhood test fixture

`*.network.json` here is a **normalised `RunNetwork`** (our own representation —
no raw OSM tags) built from live OpenStreetMap data via Overpass: the runnable
way network plus the area's green spaces (parks, rec grounds, commons,
cemeteries, woods). It exists so candidate-search can be validated against real
geography deterministically, offline, in CI.

## Developer-provided test location

The coordinates in `dev-location.ts` were supplied by a developer **only** to
build this fixture. They are confined to `test/`:

- nothing in `src/` imports them
- they are never logged, sent to analytics, or put in error reports
- they never appear in the production UI

## Regenerating / changing the location

Edit `dev-location.ts`, then:

```bash
npm run dev:build-fixture            # OSM network + green space, from Overpass
npm run dev:build-elevation          # coarse elevation grid, from Open-Topo-Data
# or, from a saved Overpass response:
npm run dev:build-fixture -- --raw path/to/overpass.json
```

`build-fixture` rewrites `<slug>.network.json` (coords rounded to ~0.1 m,
clipped to the radius). `build-elevation` writes `<slug>.elevation.json`
(a ~120 m grid).

## Current fixture

| | |
|---|---|
| area | NW London (`nw-london-dev`) |
| radius | 2 km |
| source | `overpass-api.de`, ODbL |

Data © OpenStreetMap contributors.
