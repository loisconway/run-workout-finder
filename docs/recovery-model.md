# Recovery — domain model & spatial interpretation

> Status: **modelled now, not a scoring dimension yet.** `recovery_support` is
> defined in `dimensions.ts` with `deferred: true` and weight 0.

## The product concept

`5 × 800 m, 1 min easy jog recovery` is not an 800 m route-finding problem. The
runner needs somewhere that supports the repeated pattern

```
800 m hard → recovery → 800 m hard → recovery → …
```

five times, in one place, without re-navigating or crossing a road between reps.
A technically excellent isolated 800 m segment whose recovery requires crossing
a busy road is **worse** than an 800 m loop, a 400 m loop, or a long clear path.

## Domain-model changes (implemented)

### Workout

- `RecoverySpec { target: StepTarget; effort?: "jog" | "walk" | "static" }` —
  time- or distance-based, like any target.
- `WorkoutStep.recovery?: RecoverySpec` — the canonical form: `5 × 800 m` is
  **one** step with `repeat: 5` and an embedded `recovery`.
- `resolveRecovery(workout, drivingStep)` — reads the embedded field, else falls
  back to a legacy sibling `recovery` step (treated as a jog).
- Time-based **reps** (`1 min hard`) now get an estimated `targetLengthMeters`
  from `ASSUMED_INTERVAL_PACE_SEC_PER_KM`, with `SegmentRequirement.lengthIsEstimate = true`
  and a wider tolerance. Without this a fartlek has no spatial meaning at all.

### Assumed paces (`core/constants.ts`)

`ASSUMED_JOG_PACE_SEC_PER_KM` (420), `ASSUMED_WALK_PACE_SEC_PER_KM` (840),
`ASSUMED_INTERVAL_PACE_SEC_PER_KM` (255). App-wide **assumptions**, not
per-runner values. Anything derived from them is flagged as an estimate.

### Spatial requirements

- `RecoveryRequirement` on `SpatialRequirements`:
  - `source: "distance" | "time"`
  - `approxDistanceMeters` — explicit for distance, an estimate for time
  - `distanceIsEstimate`, `durationSeconds?`, `effort`
  - **`needsContinuousSpaceMeters`** — the real spatial ask: continuous runnable
    space for one recovery, *beyond the rep*, with no navigation or road
    crossing. `0` for a `static` rest.
- `SpatialRequirements.cohesiveVenue: boolean` — true for any repeated workout.
- `sessionUnitMeters(req)` — `rep + recovery`: the continuous space one
  work → recovery cycle ideally uses. `undefined` when there's no recovery.

### Candidate analysis

- `RouteCandidate.recoveryHeadroomMeters` — clean runnable space contiguous with
  the rep, available for a recovery jog:
  - **loop** → `distanceMeters` (you keep jogging round — effectively unbounded)
  - **open route** → `longestUninterruptedMeters − min(routeLength, repDistance)`

Nothing else in candidate *generation* changed. The recovery ↔ candidate
comparison is left to the (deferred) scorer.

## Spatial interpretation

The right abstraction is a **recovery-compatible venue**, not a separately
routed recovery. A venue is recovery-compatible when, after each rep, the runner
can complete the recovery and be positioned for the next rep without a new road
crossing or awkward navigation. By route type:

| Type | How recovery works | Compatible when |
|---|---|---|
| Loop ≈ target | Jog on round past the finish line | Always (there's runnable continuation — nearly always true) |
| Loop ≈ ½ target (2 laps) | Jog on after the 2nd lap | Always |
| Long straight / path | Run the rep, jog on, next rep back the other way | `longestUninterrupted ≥ rep + recovery` |
| Out-and-back | Jog easy on the line / pause at the turnaround | Recovery ≈ jog-back distance, or headroom for a short jog-on |

So most of the recovery signal is **already computed**: `longestUninterruptedMeters`,
loop `execution`, `trafficFree`. Recovery mainly *raises the bar* from
"fit one rep" to "fit rep + recovery" and adds the cohesive-venue nudge.

## Product scenarios

| # | Workout | Recovery need | Ideally search for |
|---|---|---|---|
| **A** | 5 × 800 m, 1 min rec | ~140 m jog (estimate) | 800 m loop (jog on) · 400 m loop (2 laps) · ≥ ~950 m clear flat path. Traffic-free, one area. |
| **B** | 5 × 800 m, 200 m rec | 200 m (explicit) | Same as A; venue must give ≥ ~1000 m continuous space or an 800/400 m loop. |
| **C** | 10 × 400 m, 1 min rec | ~140 m jog | 400 m loop (jog ~⅓ lap) · 200 m loop · ≥ ~550 m clear path. 20 transitions → prize *minimal navigation* and a tight venue. |
| **D** | 6 × 1 km, 90 s rec | ~215 m jog | 1 km loop · 500 m loop (2 laps) · ≥ ~1.2 km clear flat path (canal towpath). Fewer transitions → a little more navigation OK. |
| **E** | 20 min tempo | none | One long uninterrupted flat route, ~5 km, loop or out-and-back. `recovery` undefined, `cohesiveVenue` false. |
| **F** | 10 × 1 min hard / 1 min easy | ~140 m jog; rep ~235 m (estimate) | Any long traffic-free flat stretch ≥ ~600 m, or a loop. Exact distances barely matter — this is "space to keep running on good ground". `lengthIsEstimate = true`. |

## Implement now vs defer

**Now (done):**
- `RecoverySpec` + `WorkoutStep.recovery` + parser + `resolveRecovery`.
- Assumed-pace constants; time-based rep estimation with `lengthIsEstimate`.
- `RecoveryRequirement`, `SpatialRequirements.recovery` + `cohesiveVenue`,
  `sessionUnitMeters`.
- `RouteCandidate.recoveryHeadroomMeters` (cheap, `interruption`-derived).
- `recovery_support` scoring dimension **defined and deferred** (weight 0).
- Diagnostic shows recovery need, session unit, per-candidate headroom + a
  provisional `recoverySupport` label.

**Deferred (deliberately):**
- Recovery as a weighted scoring dimension — needs the core score working first
  to calibrate against flatness / length / simplicity.
- Actually routing a recovery path.
- Warm-up / cool-down route planning (the `RoutingProvider`, still stubbed).
- Multi-venue reasoning (intervals in park A, warm-up route B).
- Widening candidate *generation* to prefer `rep + recovery` unit lengths
  (e.g. a 1000 m loop where you run 800 hard + 200 jog = one lap).
- Per-runner pace; refining the assumed paces.
- Fartlek-specific venue logic beyond "time-based → continuous-space need".

## Effect on the recommendation architecture

1. `translateWorkout` stays the single Workout → spatial-requirement seam;
   recovery is just another field it fills.
2. The scorer gains `recovery_support` but **disabled for the MVP**. When
   enabled it mostly *re-weights existing signals* (`longestUninterrupted`,
   loop `execution`, `trafficFree`) against `RecoveryRequirement`, plus a
   `cohesiveVenue` nudge — it needs almost no new geographic analysis.
3. The eventual product output is a `SessionPlan`: venue + per-rep execution +
   a recovery description + warm-up/cool-down suggestions. Recovery is one
   input to that, surfaced in the explanation ("run the loop, jog ~150 m on
   between reps").
4. `anchor_proximity` already partly covers "stay in one area"; `cohesiveVenue`
   formalises the intent without a new geo metric.

## Recommendation: model now, score later

Agreed with the stated instinct. Recovery representation is cheap and the
workout schema is wrong without it (the AI layer and UI both need it). Recovery
*scoring* should wait until the core recommendation system works and can be
calibrated — turning recovery on early risks over-fitting the venue search
before the simpler case is validated.
