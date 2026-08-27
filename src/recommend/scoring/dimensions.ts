/**
 * The dimensions the recommendation engine will score a `RouteCandidate` on.
 *
 * This file defines *what* is measured and *why*. It deliberately does NOT set
 * final weights — `PROVISIONAL_EQUAL_WEIGHTS` is a placeholder so the pipeline
 * can be wired end to end. Real weights must be tuned against user-labelled
 * candidates for real workouts (see `docs/scoring-dimensions.md`).
 *
 * Nothing here consumes a `Workout`; all inputs come from `RouteCandidate` +
 * `SegmentRequirement`, per the layering in ARCHITECTURE.md.
 */
export type ScoringDimensionKey =
  | "length_fit"
  | "repetition_fit"
  | "flatness"
  | "surface_quality"
  | "traffic_exposure"
  | "route_simplicity"
  | "interruptions"
  | "anchor_proximity"
  | "green_context"
  | "data_confidence"
  | "recovery_support";

export interface ScoringDimension {
  key: ScoringDimensionKey;
  title: string;
  /** One-paragraph explanation of what this measures and why it matters. */
  description: string;
  /** Candidate / requirement fields that feed it. */
  inputs: string[];
  /** All dimensions are normalised so a higher sub-score is better. */
  direction: "higher-is-better";
  /**
   * When true, the dimension is defined but NOT part of the MVP score — its
   * weight stays 0 until the core recommendation system is validated.
   */
  deferred?: boolean;
}

export const SCORING_DIMENSIONS: readonly ScoringDimension[] = [
  {
    key: "length_fit",
    title: "Length fit",
    description:
      "How close the best execution strategy's covered distance is to the " +
      "target. NOT simply |routeDistance − target|: an 800 m loop run once and " +
      "a 400 m loop run twice both cover 800 m with zero deviation. Uses the " +
      "chosen strategy's deviationMeters + partialMeters.",
    inputs: [
      "execution.best.deviationMeters",
      "execution.best.partialMeters",
      "requirement.targetLengthMeters",
    ],
    direction: "higher-is-better",
  },
  {
    key: "repetition_fit",
    title: "Execution cleanliness",
    description:
      "Whether there is a clean way to run the rep here. `direct` and " +
      "`clean-multi-lap` (2–3 whole laps) score high; `slight-partial` lower; " +
      "`awkward-partial` (e.g. 1.33 laps) low; `too-long` (must stop part-way " +
      "round a loop) lowest. Also considers how many unit repeats the strategy " +
      "needs. Separate from length_fit so 'simple composition' is weighted " +
      "independently of raw distance error.",
    inputs: ["execution.best.quality", "execution.best.kind", "execution.best.unitRepeats"],
    direction: "higher-is-better",
  },
  {
    key: "flatness",
    title: "Flatness",
    description:
      "For interval reps, flat ground matters. Uses the banded elevation " +
      "profile (avg absolute gradient + uncertainty), compared against the " +
      "requirement's maxAvgGradePercent as a tolerance, not a hard cut. " +
      "Reported and scored with the profile's own uncertainty — a route that " +
      "is 'flat ± 1.5%' is not distinguished from 'flat ± 1%'.",
    inputs: ["elevation.gradient", "elevation.quality", "requirement.maxAvgGradePercent"],
    direction: "higher-is-better",
  },
  {
    key: "surface_quality",
    title: "Surface",
    description:
      "Paved / firm ground is better for fast reps than loose. `unknown` is " +
      "NOT penalised (most paths have no surface tag) — it feeds " +
      "data_confidence instead. Loose surface is a mild down-weight against " +
      "the requirement's minSurface.",
    inputs: ["osm.surfaces", "requirement.minSurface"],
    direction: "higher-is-better",
  },
  {
    key: "traffic_exposure",
    title: "Traffic exposure",
    description:
      "How much motor traffic the route runs alongside. `none`/`low` score " +
      "high; a route on or beside a through-road scores low. Compared against " +
      "the requirement's maxTraffic. `unknown` is not penalised.",
    inputs: ["osm.traffic", "trafficFree", "requirement.maxTraffic"],
    direction: "higher-is-better",
  },
  {
    key: "route_simplicity",
    title: "Route simplicity",
    description:
      "A simple route beats a convoluted one. Combines turn density, sharp " +
      "turns, mean turn severity, junction count, geometry irregularity, and " +
      "how bunched the features are (tightestFeatureSpacingMeters — a route " +
      "with everything crammed into 100 m is worse than the same count spread " +
      "evenly). Exists so '100% inside a park' can NOT rescue a convoluted " +
      "loop — green_context and route_simplicity are weighted separately.",
    inputs: [
      "complexity.turnsPer100m",
      "complexity.sharpTurns",
      "complexity.meanTurnSeverityDeg",
      "complexity.tightestFeatureSpacingMeters",
      "complexity.irregularity",
    ],
    direction: "higher-is-better",
  },
  {
    key: "interruptions",
    title: "Interruptions",
    description:
      "How the rep flows. Primary signal: longestUninterruptedMeters — the " +
      "longest stretch with no road/mapped crossing. '800 m with 2 junctions " +
      "near the end' (longest ~650 m) beats '800 m with a crossing every " +
      "150 m' (longest ~150 m) even at the same crossing count. Inferred road " +
      "crossings weigh heavily; one-sided side junctions lightly. Distinct " +
      "from route_simplicity (shape, not stopping).",
    inputs: [
      "interruption.longestUninterruptedMeters",
      "interruption.longestUninterruptedFraction",
      "roadCrossingCount",
      "sideJunctionCount",
      "crossingCount",
    ],
    direction: "higher-is-better",
  },
  {
    key: "anchor_proximity",
    title: "Anchor proximity",
    description:
      "How far the venue is from the runner's chosen start. A great venue " +
      "1.5 km away is still worth showing but loses to an equal one nearby. " +
      "Soft — it should shade ranking, not gate it.",
    inputs: ["distanceFromAnchorMeters", "requirement (implied search radius)"],
    direction: "higher-is-better",
  },
  {
    key: "green_context",
    title: "Green-space context",
    description:
      "A contextual signal, not an assumption that green space is always " +
      "best. Uses coverage (fraction of the route inside a space) and the " +
      "space *type*: park / recreation_ground / common are preferred; " +
      "woodland / grassland / nature_reserve are neutral; cemetery is a " +
      "down-weight (still allowed). Private/inaccessible spaces are already " +
      "excluded upstream. A flat, simple street route can outrank a " +
      "park route — this dimension is bounded so it cannot dominate.",
    inputs: ["greenSpace.coverage", "greenSpace.kind", "greenSpaceDesirability()"],
    direction: "higher-is-better",
  },
  {
    key: "data_confidence",
    title: "Data confidence",
    description:
      "How much of the assessment rests on present vs missing OSM data " +
      "(unknown surface, unknown traffic, sparse elevation). Low confidence " +
      "should widen the gap a candidate needs to win by, and drive the " +
      "explanation text ('surface not recorded — assumed pavement'). It does " +
      "not by itself make a route bad.",
    inputs: ["osm.surfaces (unknown share)", "osm.traffic (unknown share)", "elevation.quality"],
    direction: "higher-is-better",
  },
  {
    key: "recovery_support",
    title: "Recovery support",
    description:
      "Whether the venue supports the work → recovery → work cycle without " +
      "leaving it or crossing a road. A loop scores full (jog on round). An " +
      "open route scores on recoveryHeadroomMeters vs the recovery's " +
      "needsContinuousSpaceMeters. An isolated segment whose recovery would " +
      "cross a busy road scores low. DEFERRED — modelled now, weight stays 0 " +
      "until the core score is validated (see docs/recovery-model.md).",
    inputs: [
      "candidate.recoveryHeadroomMeters",
      "candidate.type",
      "requirement.recovery.needsContinuousSpaceMeters",
      "requirement.cohesiveVenue",
    ],
    direction: "higher-is-better",
    deferred: true,
  },
] as const;

export type ScoringWeights = Record<ScoringDimensionKey, number>;

/**
 * PLACEHOLDER. Non-deferred dimensions weighted equally, deferred ones at 0.
 * This is NOT a tuned model and must not ship as-is — it exists only so the
 * ranking pipeline can be built end to end.
 */
export const PROVISIONAL_EQUAL_WEIGHTS: ScoringWeights = Object.fromEntries(
  SCORING_DIMENSIONS.map((d) => [d.key, d.deferred ? 0 : 1]),
) as ScoringWeights;
