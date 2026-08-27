# Recommendation scoring — proposed dimensions

> Status: **dimensions defined, weights NOT set.** The engine is not built.
> Weights must be tuned against user-labelled real candidates. Source of truth
> for the list is `src/recommend/scoring/dimensions.ts`.

The recommendation engine scores each `RouteCandidate` against a
`SegmentRequirement`. It never sees the `Workout`. Every dimension is normalised
so **higher = better**; the overall score is a weighted sum, weights configurable
(env / config file / per-workout profile — TBD).

## Core principle

The best candidate is the best **venue** for the reps, not the one whose
distance is closest to the interval. `length_fit` and `repetition_fit` encode
that: an 800 m loop and a 400 m loop (2 laps) both score full for an 800 m rep;
a 600 m loop (1.33 laps) does not.

## Dimensions

| # | Key | Measures | Key inputs |
|---|-----|----------|-----------|
| 1 | `length_fit` | Distance from the candidate's unit to a distance that composes the rep cleanly — *not* `\|distance − target\|` | `repetitionFit.lapsPerRep`, `partialLapMeters` |
| 2 | `repetition_fit` | Whether reps land without an awkward partial lap; whole/simple lap counts score high | `repetitionFit.quality`, `lapRemainder`, `nearestWholeLaps` |
| 3 | `flatness` | Banded average gradient vs the requirement's max, reported with the profile's own uncertainty | `elevation.gradient`, `elevation.quality` |
| 4 | `surface_quality` | Paved/firm preferred for fast reps; `unknown` **not** penalised (feeds #10 instead) | `osm.surfaces`, `requirement.minSurface` |
| 5 | `traffic_exposure` | Motor-traffic proximity vs the requirement's max; `unknown` not penalised | `osm.traffic`, `trafficFree` |
| 6 | `route_simplicity` | Turn density, sharp turns, junctions, geometry irregularity — a simple route beats a convoluted one | `complexity.*` |
| 7 | `interruptions` | How often a rep is broken: inferred road crossings (heavy), one-sided side junctions (light), mapped crossings | `roadCrossingCount`, `sideJunctionCount`, `crossingCount` |
| 8 | `anchor_proximity` | Distance from the runner's start — soft, shades ranking, does not gate | `distanceFromAnchorMeters` |
| 9 | `green_context` | Contextual, bounded. Coverage × space *type*: park/rec-ground/common preferred, woodland/grassland neutral, **cemetery down-weighted**. Private spaces already excluded upstream | `greenSpace.coverage`, `greenSpace.kind`, `greenSpaceDesirability()` |
| 10 | `data_confidence` | Share of the assessment resting on missing OSM data — widens the margin a candidate must win by, drives explanation text | unknown-tag shares, `elevation.quality` |

## Why some are separate

- **`length_fit` vs `repetition_fit`** — so "close to a good distance" and
  "simple whole number of laps" can be weighted independently. A 405 m loop and
  a 360 m loop both compose ~2 laps but the first is a better length.
- **`route_simplicity` vs `green_context`** — deliberately independent and
  `green_context` is bounded, so "100 % inside a park" **cannot** rescue a
  highly convoluted loop.
- **`route_simplicity` vs `interruptions`** — shape vs stopping. A big smooth
  loop that crosses two roads is simple but interrupted; a wiggly traffic-free
  park path is the reverse.
- **`data_confidence` as its own axis** — missing data should lower confidence,
  not directly lower the score, per the "unknown stays unknown" principle.

## Not yet decided

- Weight values, and whether they vary by workout kind (interval vs tempo vs
  long run) — likely a small set of named weight profiles.
- Whether `flatness` and `traffic_exposure` are hard filters at some threshold
  or always soft.
- How `repetition_fit` treats "shuttle" straights (unit < ½ target).
