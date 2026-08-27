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
npm run dev:build-fixture            # fetches fresh OSM data from Overpass
# or, from a saved Overpass response:
npm run dev:build-fixture -- --raw path/to/overpass.json
```

This rewrites `<slug>.network.json`. Coordinates are rounded to ~0.1 m and the
network is clipped to the configured radius to keep the committed file lean.

## Current fixture

| | |
|---|---|
| area | NW London (`nw-london-dev`) |
| radius | 2 km |
| source | `overpass-api.de`, ODbL |

Data © OpenStreetMap contributors.
