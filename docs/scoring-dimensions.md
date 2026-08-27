# Recommendation scoring — dimension analysis

> **The scorer is now built** — see `docs/scoring-model.md` for the live model,
> the `intervals` profile weights, and how to read a breakdown. This file keeps
> the earlier analysis of which raw metrics carry independent signal. Source of
> truth for the dimension list is `src/recommend/scoring/dimensions.ts`; the
> keys were since renamed (`repetition_fit` → folded into `execution`,
> `data_confidence` → the separate `confidence`, `recovery_support` → `recovery`).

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

## Which metrics are genuinely useful vs redundant

From the 49-candidate NW London diagnostic (800 m rep). Correlations are
sample-specific — a flatter, denser or more suburban area would differ — but the
structure is informative.

**Genuinely distinct signals (keep as scoring inputs):**

| Signal | Why it stands alone |
|---|---|
| `execution.best` (kind + quality + deviation) | Not derivable from route distance. `direct 800` vs `2 laps of 400` vs `out-and-back` are different runs on different ground. |
| `interruption.longestUninterruptedMeters` | Corr **0.39** with complexity, **−0.12** with interruptionCount. This is the metric the counts miss — 2 crossings bunched at the start ≠ 2 spread out. The single most valuable addition this phase. |
| `elevation.gradient` (avg + band + uncertainty) | Corr 0.30 with complexity — steepness and twistiness are independent, as expected. |
| `greenSpace` (coverage + kind) | Independent; bounded so it can't dominate. |
| `distanceFromAnchorMeters` | Independent. |
| `dataConfidence` | Meta-signal; independent. |
| `meanTurnSeverityDeg` | Corr **0.30** with turn count — 3 gentle bends ≠ 3 hairpins. Modest but real extra information. |

**Redundant in practice (demote to display-only, or fold into a composite):**

| Signal | Redundant with | Corr |
|---|---|---|
| `turns`, `sharpTurns` | `complexity.score`, `junctions`, `irregularity` | 0.74–0.92 |
| `junctions` ↔ `irregularity` ↔ `turns` | each other (one twistiness factor) | 0.79–0.89 |
| `meanUninterruptedMeters` | `longestUninterruptedMeters` | 0.89 |
| `interruptionCount` | `roadCrossingCount` (+ mapped) | 0.79 |
| `sideJunctionCount` | weak everywhere; partly `complexity` | 0.75 w/ complexity, low elsewhere |
| `tightestFeatureSpacingMeters` | `junctions` (−0.67) — keeps *some* independent info; revisit |

**Overlap between the 10 dimensions:**

- `length_fit` ⟷ `repetition_fit` — both about distance composition. Keep
  separate: `length_fit` is "how close to the target", `repetition_fit` is
  "how clean the *way* you'd run it" (kind + whole units). Their weights will
  correlate.
- `traffic_exposure` ⟷ `interruptions` — both penalise roads. `interruptions`
  is about *stopping mid-rep*; `traffic_exposure` is about *running alongside*
  traffic the whole time. Distinct enough to keep.
- `route_simplicity` — its internal components are highly correlated, but the
  *composite* is a legitimate single axis. Feed the composite, not the parts.

**Provisional recommendation for the scorer's inputs:** `execution` (2 axes),
`longestUninterrupted` + `roadCrossings` (interruptions), `gradient` (flatness),
`route_simplicity` composite, `greenSpace`, `anchor distance`, `traffic`,
`surface`, `dataConfidence` — 10 axes, but expect `length_fit`/`repetition_fit`
and `traffic`/`interruptions` weights to move together.

## Not yet decided

- Weight values, and whether they vary by workout kind — likely a small set of
  named weight profiles.
- Whether `flatness` and `traffic_exposure` are hard filters at some threshold
  or always soft.
- Whether longer units deserve a *bonus* for interval workouts (the recovery
  jog can absorb an overshoot) — noted, not modelled.
