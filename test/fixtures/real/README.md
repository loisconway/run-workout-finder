# Real-neighbourhood test fixture (local only)

`<slug>.network.json` is a **normalised `RunNetwork`** (our own representation —
no raw OSM tags) built from live OpenStreetMap data via Overpass: the runnable
way network plus the area's green spaces (parks, rec grounds, commons,
cemeteries, woods). `<slug>.elevation.json` is a coarse (~120 m) elevation grid
for the same area. Together they let candidate search, scoring and session
planning be validated against real geography deterministically and offline.

## Privacy: nothing location-specific is committed

The location is chosen by the developer and may be personal (e.g. near home).
So `dev-location.json`, `*.network.json` and `*.elevation.json` in this folder
are **gitignored**. Only the loader, this README and
`dev-location.example.json` (a public landmark) are tracked.

- nothing in `src/` imports the location
- it is never logged, sent to analytics, or put in error reports
- it never appears in the production UI

Without the fixture (CI, fresh clones) the real-geography tests are skipped
(`HAS_DEV_FIXTURE` in `load.ts`); everything else still runs.

## Setting up / changing the location

```bash
cp test/fixtures/real/dev-location.example.json test/fixtures/real/dev-location.json
# edit lat/lng/label/slug as you like, then:
npm run dev:build-fixture            # OSM network + green space, from Overpass
npm run dev:build-elevation          # coarse elevation grid, from Open-Topo-Data
# or, from a saved Overpass response:
npm run dev:build-fixture -- --raw path/to/overpass.json
```

`build-fixture` writes `<slug>.network.json` (coords rounded to ~0.1 m, clipped
to the radius). `build-elevation` writes `<slug>.elevation.json`.

Data © OpenStreetMap contributors (ODbL).
