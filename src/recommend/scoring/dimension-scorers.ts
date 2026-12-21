import {
  type RouteCandidate,
  type ScoringDimensionKey,
  type SegmentRequirement,
  type SpatialRequirements,
  type TrafficExposure,
  clamp,
  greenSpaceDesirability,
} from "@/core";
import type { ScoringProfile } from "./profiles";

/**
 * One pure function per scoring dimension: `(ctx) => { subScore 0–1, detail }`.
 * Higher sub-score is always better. No dimension reads another's output.
 */
export interface ScoreContext {
  candidate: RouteCandidate;
  spatial: SpatialRequirements;
  /** `spatial.primarySegment` — the caller guarantees it exists. */
  requirement: SegmentRequirement;
  profile: ScoringProfile;
}

export type DimensionResult = { subScore: number; detail: string };
type DimFn = (ctx: ScoreContext) => DimensionResult;

const r2 = (n: number): number => Math.round(n * 100) / 100;

// --- execution: how cleanly the rep can be run here ---------------------

const scoreExecution: DimFn = ({ candidate, profile }) => {
  const s = candidate.execution.best;
  let sub = profile.params.executionBand[s.quality];
  sub -= profile.params.executionKindPenalty[s.kind];
  // Many repeats per rep is more to manage.
  sub -= Math.max(0, s.unitRepeats - 2) * 0.06;
  return {
    subScore: clamp(sub, 0, 1),
    detail: `${s.summary} — ${s.quality}${s.kind === "direct" ? "" : ` (${s.kind})`}`,
  };
};

// --- length_fit: raw proximity of the ROUTE to the target length -------

const scoreLengthFit: DimFn = ({ candidate, requirement }) => {
  const target = requirement.targetLengthMeters;
  const tol = requirement.toleranceMeters;
  const err = Math.abs(candidate.distanceMeters - target);
  const over = Math.max(0, err - tol);
  const sub = 1 - clamp(over / (target * 0.7), 0, 1);
  const rel = candidate.distanceMeters < target ? "shorter" : "longer";
  return {
    subScore: r2(sub),
    detail:
      over === 0
        ? `${Math.round(candidate.distanceMeters)} m — within ±${tol} m of ${target} m`
        : `${Math.round(candidate.distanceMeters)} m — ${Math.round(err)} m ${rel} than ${target} m${
            requirement.lengthIsEstimate ? " (target is an estimate)" : ""
          }`,
  };
};

// --- flatness: point-estimate gradient vs the requirement's budget -----

const scoreFlatness: DimFn = ({ candidate, requirement, profile }) => {
  const e = candidate.elevation;
  if (!e) return { subScore: 0.5, detail: "elevation not assessed" };
  const g = e.gradient;
  const budget = requirement.maxAvgGradePercent;
  const over = g.avgAbsPercent - budget;
  const sub =
    over <= 0 ? 1 : 1 - clamp(over / profile.params.flatnessZeroAtOver, 0, 1);
  return {
    subScore: r2(sub),
    detail: `avg |grade| ${g.avgAbsPercent}% ± ${g.uncertaintyPercent} vs ${budget}% budget (${g.band})`,
  };
};

// --- simplicity: shape only -------------------------------------------

const scoreSimplicity: DimFn = ({ candidate }) => {
  const c = candidate.complexity;
  return {
    subScore: r2(clamp(1 - c.score, 0, 1)),
    detail: `${c.turns} turns (${c.sharpTurns} sharp, mean ${c.meanTurnSeverityDeg}°), ${c.junctions} junctions, tightest gap ${c.tightestFeatureSpacingMeters} m`,
  };
};

// --- interruptions: does the rep flow --------------------------------

const scoreInterruptions: DimFn = ({ candidate, requirement }) => {
  const it = candidate.interruption;
  const repDist = Math.min(candidate.distanceMeters, requirement.targetLengthMeters);
  const fracClean = clamp(it.longestUninterruptedMeters / Math.max(1, repDist), 0, 1);
  let sub = fracClean;
  sub -= candidate.roadCrossingCount * 0.35;
  sub -= candidate.crossingCount * 0.15;
  return {
    subScore: r2(clamp(sub, 0, 1)),
    detail: `longest clear ${it.longestUninterruptedMeters} m (${Math.round(
      fracClean * 100,
    )}% of rep), ${candidate.roadCrossingCount} road crossing(s), ${it.interruptionCount} break(s)`,
  };
};

// --- rep_shape: hard turnaround / tight bend AT SPEED ----------------
//
// Distinct from `simplicity` (a small circle is geometrically simple but nasty
// to sprint round) and from `execution` (an out-and-back route run `direct`
// still reverses 180° mid-rep). The runner's stated preference: loop > a
// straight long enough to hold the whole rep > out-and-back.

const scoreRepShape: DimFn = ({ candidate, profile }) => {
  const p = profile.params.repShape;
  const kind = candidate.execution.best.kind;

  // An out-and-back *route*: a 180° reversal at speed every rep, whatever the
  // execution is labelled (its `path` already doubles back).
  if (candidate.type === "out_and_back") {
    return { subScore: p.outAndBackRoute, detail: "out-and-back — 180° turn at speed every rep" };
  }

  // A loop / lapped circuit: no reversal. The cost is bend radius — a small
  // loop means running hard around a tight curve.
  if (candidate.type === "loop" || candidate.type === "repeated_circuit") {
    const radius = candidate.distanceMeters / (2 * Math.PI);
    const sub = clamp(
      p.loopFloor + (1 - p.loopFloor) * (radius / p.comfortableLoopRadiusMeters),
      p.loopFloor,
      1,
    );
    return {
      subScore: r2(sub),
      detail:
        sub >= 0.99
          ? `loop, ~${Math.round(radius)} m bend radius — fine at speed`
          : `loop, ~${Math.round(radius)} m bend radius — tight for fast running`,
    };
  }

  // A straight: ideal when the whole rep runs along it in one direction
  // (execution `direct`). Too short → the runner shuttles (out-and-back or
  // back-and-forth), which puts the mid-rep turn back.
  if (kind === "direct") {
    return { subScore: p.straightDirect, detail: "straight — whole rep one direction, no mid-rep turn" };
  }
  return {
    subScore: p.shuttledStraight,
    detail: `straight too short — rep shuttled (${kind}), turning mid-rep`,
  };
};

// --- traffic: exposure alongside the route ---------------------------

const TRAFFIC_RANK: Record<TrafficExposure, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  unknown: 1, // treated as ~low for ranking; the uncertainty hits confidence
};

const scoreTraffic: DimFn = ({ candidate, requirement }) => {
  if (candidate.trafficFree) {
    return { subScore: 1, detail: "traffic-free — never runs on or crosses a road" };
  }
  const known = candidate.osm.traffic.filter((t) => t !== "unknown");
  if (known.length === 0) {
    return { subScore: 0.7, detail: "traffic not recorded — assumed quiet" };
  }
  const worst = known.reduce((a, b) => (TRAFFIC_RANK[a] >= TRAFFIC_RANK[b] ? a : b));
  const budget = requirement.maxTraffic === "unknown" ? "low" : requirement.maxTraffic;
  const over = TRAFFIC_RANK[worst] - TRAFFIC_RANK[budget];
  const sub = over <= 0 ? 0.9 : 1 - clamp(over / 3, 0, 1);
  return {
    subScore: r2(clamp(sub, 0, 1)),
    detail: `traffic ${[...new Set(candidate.osm.traffic)].join("/")} vs ${budget} budget`,
  };
};

// --- surface: low weight, unknown is neutral -------------------------

const scoreSurface: DimFn = ({ candidate }) => {
  const s = candidate.osm.surfaces;
  if (s.length === 0 || s.every((x) => x === "unknown")) {
    return { subScore: 0.7, detail: "surface not recorded" };
  }
  if (s.includes("loose")) return { subScore: 0.6, detail: "includes loose surface" };
  if (s.includes("firm-unpaved")) return { subScore: 0.8, detail: "firm unpaved / mixed" };
  return { subScore: 0.9, detail: "paved" };
};

// --- green_context: bounded, cannot rescue a poor route -------------

const scoreGreenContext: DimFn = ({ candidate, profile }) => {
  const g = candidate.greenSpace;
  const neutral = profile.params.greenNeutral;
  if (!g) return { subScore: neutral, detail: "not in a green space" };
  const desir = greenSpaceDesirability(g.kind);
  const anchor = desir === "preferred" ? 1 : desir === "neutral" ? 0.8 : 0.4;
  let sub = neutral + (anchor - neutral) * g.coverage;
  if (desir === "discouraged") sub = Math.max(sub, profile.params.greenDiscouragedFloor);
  return {
    subScore: r2(clamp(sub, 0, 1)),
    detail: `${Math.round(g.coverage * 100)}% inside ${g.name ?? g.kind} (${g.kind}/${desir})`,
  };
};

// --- proximity: gentle decay ----------------------------------------

const scoreProximity: DimFn = ({ candidate, profile }) => {
  const d = candidate.distanceFromAnchorMeters;
  const sub = 1 / (1 + d / profile.params.proximityHalfMeters);
  return { subScore: r2(sub), detail: `${d} m from the anchor` };
};

// --- recovery: small weight, loops are inherently fine --------------

const scoreRecovery: DimFn = ({ candidate, spatial, profile }) => {
  const rec = spatial.recovery;
  if (!rec || rec.needsContinuousSpaceMeters === 0) {
    return { subScore: 1, detail: rec ? "static recovery — no extra space needed" : "no recovery" };
  }
  const need = rec.needsContinuousSpaceMeters;
  if (candidate.type === "loop") {
    return { subScore: 1, detail: `loop — jog on round for the ~${need} m recovery` };
  }
  const headroom = candidate.recoveryHeadroomMeters;
  const sub = clamp(
    profile.params.recoveryFloor + (1 - profile.params.recoveryFloor) * (headroom / need),
    0,
    1,
  );
  return {
    subScore: r2(sub),
    detail: `${headroom} m clean headroom vs ~${need} m recovery need`,
  };
};

export const DIMENSION_SCORERS: Record<ScoringDimensionKey, DimFn> = {
  execution: scoreExecution,
  length_fit: scoreLengthFit,
  flatness: scoreFlatness,
  simplicity: scoreSimplicity,
  interruptions: scoreInterruptions,
  rep_shape: scoreRepShape,
  traffic: scoreTraffic,
  surface: scoreSurface,
  green_context: scoreGreenContext,
  proximity: scoreProximity,
  recovery: scoreRecovery,
};

// --- confidence: separate from every weighted dimension -------------

export function scoreConfidence(ctx: ScoreContext): { confidence: number; detail: string } {
  const { candidate, requirement, spatial } = ctx;
  const misses: string[] = [];
  let conf = 1;

  if (candidate.osm.surfaces.length === 0 || candidate.osm.surfaces.every((s) => s === "unknown")) {
    conf -= 0.15;
    misses.push("surface unknown");
  }
  if (candidate.osm.traffic.length === 0 || candidate.osm.traffic.every((t) => t === "unknown")) {
    conf -= 0.15;
    misses.push("traffic unknown");
  }
  if (!candidate.elevation) {
    conf -= 0.2;
    misses.push("no elevation");
  } else if (candidate.elevation.quality !== "modelled") {
    conf -= 0.1;
    misses.push(`elevation ${candidate.elevation.quality}`);
  }
  if (requirement.lengthIsEstimate) {
    conf -= 0.1;
    misses.push("rep length estimated");
  }
  if (spatial.recovery?.distanceIsEstimate) {
    conf -= 0.05;
    misses.push("recovery estimated");
  }

  return {
    confidence: r2(clamp(conf, 0.3, 1)),
    detail: misses.length ? misses.join(", ") : "all key data present",
  };
}
