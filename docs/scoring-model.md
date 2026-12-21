# Recommendation scoring model (v1 — provisional)

> This is a **transparent, provisional** scorer meant to be inspected, tuned and
> challenged with real examples. It is NOT the final model. Every number below
> is a starting point, not a decision.

## Shape

```
candidates ──► scoreCandidate(candidate, spatialRequirements, profile)
                 │  11 pure dimension functions, each → sub-score 0–1 (higher better)
                 │  + scoreConfidence  → 0–1  (separate; a small shrink, never a dimension)
                 ▼
             CandidateScore { quality 0–100, confidence 0–1, total 0–100, dimensions[] }
                 ▼
recommend(...) ──► RouteRecommendation[]  sorted by total, with reasons + warnings
```

- `quality` = weighted mean of the 11 dimension sub-scores × 100.
- `total` = `quality × (1 − lowConfidencePenalty × (1 − confidence))` — a bounded
  shrink (≤ 12% in the `intervals` profile). **Missing data lowers confidence,
  it does not make a route bad.**
- Every dimension is always in the breakdown, in profile order, with its
  sub-score, weight and weighted points — so any ranking can be explained.

Files: `scoring/dimensions.ts` (what each measures), `scoring/dimension-scorers.ts`
(the functions), `scoring/profiles.ts` (weights + knobs), `scoring/score-candidate.ts`
(assembly), `recommend.ts` (rank + explain), `explain.ts` (reasons + warnings).

## The 11 dimensions — kept deliberately distinct

| Key | Measures | NOT |
|---|---|---|
| `execution` | Is there a *clean way to run the rep* here — direct / clean multi-lap / partial / turnaround | raw distance error |
| `length_fit` | How close the *route length itself* is to the target | whether it composes cleanly |
| `flatness` | Point-estimate gradient vs the requirement's budget | uncertainty (that's confidence) |
| `simplicity` | Route *shape* — `1 − complexity.score` | stopping / crossings |
| `interruptions` | Does the rep *flow* — longest clean stretch, road crossings | shape |
| `rep_shape` | Turning 180° or running a tight bend **at speed** — loop > full-length straight > out-and-back; tight loops and shuttled straights demoted | geometric simplicity (a small circle is simple), or execution composition |
| `traffic` | Motor traffic run *alongside* the whole time | crossing traffic (that's interruptions) |
| `surface` | Paved / firm vs loose — low weight | unknown (that's confidence) |
| `green_context` | Park/rec-ground/common (scaled by coverage); cemetery discouraged | route quality — bounded so it can't rescue a poor route |
| `proximity` | Distance from the anchor — gentle decay, small weight | a gate |
| `recovery` | Can the work→recovery→work cycle happen in one place — loop = full; open route on headroom vs need | large — small initial weight, configurable |
| *confidence* | Share resting on present vs missing data — **not weighted**, a small total shrink | quality |

## The `intervals` profile (default) — provisional weights

| dimension | weight | why (maps to the stated principles) |
|---|--:|---|
| `execution` | **0.20** | Principle 1 — the workout must be executable cleanly. Highest. |
| `interruptions` | **0.16** | Principle 3 — uninterrupted reps. |
| `flatness` | **0.16** | Principle 2 — flat when requested. |
| `simplicity` | **0.14** | Principle 3 — simple route. |
| `rep_shape` | **0.20** | No 180° / tight bend at speed — a loop clearly first (runner preference), then a straight long enough to hold the whole rep, then an out-and-back. |
| `traffic` | **0.12** | Principle 4 — minimise traffic exposure. |
| `length_fit` | **0.08** | Principle 10 — a shorter clean loop is a legitimate alternative, so length is present but light. |
| `proximity` | **0.06** | Principle 6 — closer helps, but travel for better. Small + gentle curve. |
| `green_context` | **0.05** | Principle 5 — useful context, bounded, < 8% of total weight. |
| `recovery` | **0.04** | Principle 7 — matters, small initial influence. Enabled, configurable. |
| `surface` | **0.03** | Barely matters; unknown feeds confidence (Principle 8). |
| `lowConfidencePenalty` | 0.12 | Principle 8 — missing data → up to 12% shrink, never more. |

Key `params` (also configurable): execution band scores; a small extra penalty
for non-`direct` executions (lap boundary / shuttle is a real disruption);
`repShape` = `{ comfortableLoopRadiusMeters: 55, loopFloor: 0.2, straightDirect:
0.65, shuttledStraight: 0.25, outAndBackRoute: 0.15 }` — a comfortable loop (bend
radius ≥ 55 m, ≈ a 345 m loop) scores 1.0, a full-length straight 0.65, and both
tighten from there (only a loop under ~200 m drops below a straight); `greenDiscouragedFloor = 0.35` (a cemetery route keeps this
much — Principle 9); `proximityHalfMeters = 1300`; `recoveryFloor = 0.3`.

## The `tempo` profile

One sustained effort, no reps: `length_fit` and `flatness` matter a bit less,
`simplicity` and `interruptions` a bit more, `recovery` weight 0, and `rep_shape`
**0.12** — an out-and-back tempo is one turn total, not one per rep, but the
runner still prefers a loop to running up and down a line. Otherwise the same dimensions and knobs.

## Reading a breakdown

```
# 1  total 90.7  loop 823 m  direct/exact  40 m away
     execution:+0.200(1.00)  length_fit:+0.080(1.00)  flatness:+0.160(1.00)
     simplicity:+0.081(0.58)  interruptions:+0.160(1.00)  rep_shape:+0.120(1.00)
     traffic:+0.120(1.00)  surface:+0.027(0.90)  green_context:+0.034(0.68)
     proximity:+0.058(0.97)  recovery:+0.040(1.00)
     quality 92.3 · confidence 0.85 (elevation sparse, recovery estimated)
```

`key:+weightedPoints(subScore)`. Here the only thing holding it back is
`simplicity` (0.58 — a 15-junction park loop). `green_context` contributes only
`+0.034` — it is **not** what put this route on top; proximity and flatness are.

Run `npm run dev:recommend` for scenarios A–E and `-- --experiment` for the
strategy comparison.

## Known limitations (v1)

- **Weights are untuned.** They encode the stated principles' *ordering*, not a
  calibrated model. Adjust them by looking at breakdowns, not by eyeballing the
  final list.
- **Elevation is `sparse` everywhere** (a ~120 m grid), so every route's
  `confidence` is ≤ 0.85 and `flatness` carries a wide uncertainty it does not
  currently act on beyond confidence.
- **Long tempo efforts** (scenario E, ~4.7 km): candidate generation is sized
  for the primary segment, so the longest routes found are ~3 km — `length_fit`
  honestly scores that low. Not a scorer bug; a generation ceiling.
- **`green_context` weight is so low** that a "discouraged" cemetery route still
  ranks well if everything else is strong (scenario C #2). It carries a warning.
  Whether that is right is a weight decision — the breakdown makes it visible.
- The confidence shrink is uniform; it does not yet widen the *margin* a
  low-confidence route must win by.

## Adding / changing a profile

Edit `scoring/profiles.ts`: add a `ScoringProfile` to `PROFILES`. Weights are
relative (normalised at scoring time). `profiles.test.ts` guards that every
profile weights exactly the documented dimensions and that the `intervals`
priority ordering holds.
