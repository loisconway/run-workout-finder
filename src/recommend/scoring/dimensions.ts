import type { ScoringDimensionKey } from "@/core";

/**
 * What each scoring dimension measures and why. The *scoring functions* live in
 * `dimension-scorers.ts`; the *weights* live in `profiles.ts`. This file is the
 * reference for humans (and `docs/scoring-model.md`).
 *
 * All dimensions are normalised so a higher sub-score is better. `confidence`
 * is intentionally NOT a dimension — see `scoreConfidence`.
 */
export interface ScoringDimension {
  key: ScoringDimensionKey;
  title: string;
  description: string;
  /** Candidate / requirement fields that feed it. */
  inputs: string[];
}

export const SCORING_DIMENSIONS: readonly ScoringDimension[] = [
  {
    key: "execution",
    title: "Execution cleanliness",
    description:
      "Is there a clean way to run the rep here? `direct` (run it once) and " +
      "`clean-multi-lap` (2–3 whole laps) score high; a mid-rep turnaround or " +
      "an awkward partial lap score low; a loop you must stop part-way round " +
      "scores lowest. NOT the same as raw distance error — a 400 m loop run " +
      "twice executes an 800 m rep perfectly.",
    inputs: ["execution.best.quality", "execution.best.kind", "execution.best.unitRepeats"],
  },
  {
    key: "length_fit",
    title: "Length fit",
    description:
      "How close the *route itself* is to the target length. Kept separate " +
      "from `execution`: an exact 800 m straight and a 400 m loop can both " +
      "execute the rep cleanly, but the straight is the closer length. A " +
      "shorter repeatable loop is a legitimate alternative, just not the " +
      "literal length — this dimension expresses that gap without vetoing it.",
    inputs: ["candidate.distanceMeters", "requirement.targetLengthMeters", "requirement.toleranceMeters"],
  },
  {
    key: "flatness",
    title: "Flatness",
    description:
      "Average absolute gradient vs the requirement's budget (2% for reps, " +
      "3.5% for tempo). Point estimate drives the sub-score; the profile's " +
      "uncertainty drives `confidence`, not this. When flatness is not " +
      "requested (a low-flatness profile) the weight is small, not the score.",
    inputs: ["candidate.elevation.gradient", "requirement.maxAvgGradePercent"],
  },
  {
    key: "simplicity",
    title: "Route simplicity",
    description:
      "Shape only. `1 − complexity.score` — turn density + severity, sharp " +
      "turns, junctions, geometry irregularity, and how bunched the features " +
      "are. Separate from `interruptions`: a big smooth loop that crosses two " +
      "roads is simple but interrupted; a wiggly traffic-free park path is " +
      "the reverse.",
    inputs: ["candidate.complexity.score"],
  },
  {
    key: "interruptions",
    title: "Interruptions",
    description:
      "Does the rep flow? Primary signal: the fraction of the rep inside its " +
      "longest uninterrupted stretch (no road / mapped crossing). Inferred " +
      "road crossings then subtract hard. '2 crossings near the end' beats 'a " +
      "crossing every 150 m' at the same count.",
    inputs: [
      "candidate.interruption.longestUninterruptedMeters",
      "candidate.roadCrossingCount",
      "candidate.crossingCount",
    ],
  },
  {
    key: "rep_shape",
    title: "Rep shape (turning at speed)",
    description:
      "Does running the rep force a hard 180° turnaround or a tight bend *at " +
      "speed*? Stated preference: a loop (no reversal) beats a straight long " +
      "enough to hold the whole rep, which beats an out-and-back (reverses " +
      "every rep). A loop too tight to sprint round is demoted by bend radius; " +
      "a straight too short to avoid shuttling is treated like an out-and-back. " +
      "Distinct from `simplicity` (a small circle is geometrically simple) and " +
      "`execution` (an out-and-back route run `direct` still reverses mid-rep).",
    inputs: ["candidate.type", "candidate.execution.best.kind", "candidate.distanceMeters"],
  },
  {
    key: "traffic",
    title: "Traffic exposure",
    description:
      "How much motor traffic the route runs *alongside* the whole time — " +
      "distinct from `interruptions` (stopping to cross). `trafficFree` scores " +
      "full; otherwise the worst traffic class vs the requirement's max. " +
      "`unknown` is neutral and feeds `confidence`.",
    inputs: ["candidate.trafficFree", "candidate.osm.traffic", "requirement.maxTraffic"],
  },
  {
    key: "surface",
    title: "Surface",
    description:
      "Paved / firm is better for fast reps than loose. Low weight. `unknown` " +
      "is NOT penalised — most paths have no surface tag — it feeds " +
      "`confidence` instead.",
    inputs: ["candidate.osm.surfaces"],
  },
  {
    key: "green_context",
    title: "Green-space context",
    description:
      "Contextual, and bounded so it cannot rescue a poor route. No green " +
      "space is neutral. Park / recreation ground / common scale up with " +
      "coverage; cemetery is discouraged (a down-weight, never excluded); " +
      "private spaces are already filtered out upstream.",
    inputs: ["candidate.greenSpace.kind", "candidate.greenSpace.coverage"],
  },
  {
    key: "proximity",
    title: "Anchor proximity",
    description:
      "Closer is better, but the decay is gentle and the weight is small — " +
      "the runner will travel further for a meaningfully better venue.",
    inputs: ["candidate.distanceFromAnchorMeters"],
  },
  {
    key: "recovery",
    title: "Recovery support",
    description:
      "Whether the venue supports the work → recovery → work cycle without " +
      "leaving it or crossing a road. A loop scores full. An open route scores " +
      "on recovery headroom vs the recovery's continuous-space need. Small " +
      "initial weight, configurable — see docs/recovery-model.md.",
    inputs: [
      "candidate.recoveryHeadroomMeters",
      "candidate.type",
      "requirements.recovery.needsContinuousSpaceMeters",
    ],
  },
] as const;

/** Confidence is separate from every weighted dimension (see `scoreConfidence`). */
export const CONFIDENCE_NOTE =
  "confidence (0–1) is not a weighted dimension: missing OSM data, sparse " +
  "elevation and estimated lengths lower it, and it applies a small shrink to " +
  "the total — it never by itself makes a route bad.";
