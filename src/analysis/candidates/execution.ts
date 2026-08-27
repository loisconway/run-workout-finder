import type {
  ExecutionStrategy,
  ExecutionStrategyKind,
  RepetitionQuality,
  RouteType,
  WorkoutExecution,
} from "@/core";

/**
 * Enumerate the plausible ways a runner could physically execute ONE rep of the
 * interval on a candidate, and pick the best. Descriptive — the recommendation
 * engine decides how much an awkward composition matters.
 *
 * Unit = what the runner repeats: a loop's circuit, an out-and-back's
 * there-and-back distance, a straight's length.
 *
 * NOTE: longer units also have a place in interval training — the recovery jog
 * between reps can absorb an overshoot — but we don't weight that yet.
 */
const CLEAN = 0.06; // within 6% of target counts as "clean"

export function computeExecution(
  type: RouteType,
  unitMeters: number,
  targetPerRepMeters: number,
): WorkoutExecution {
  const unitsPerRep = unitMeters > 0 ? targetPerRepMeters / unitMeters : 0;
  const strategies =
    type === "loop"
      ? loopStrategies(unitMeters, targetPerRepMeters)
      : openStrategies(type, unitMeters, targetPerRepMeters);

  strategies.sort((a, b) => cost(a) - cost(b));
  return {
    targetPerRepMeters,
    unitMeters: Math.round(unitMeters),
    unitsPerRep: Math.round(unitsPerRep * 100) / 100,
    strategies,
    best: strategies[0]!,
  };
}

// --- loops --------------------------------------------------------------

function loopStrategies(unit: number, target: number): ExecutionStrategy[] {
  const units = target / unit;
  const out: ExecutionStrategy[] = [];

  if (Math.abs(units - Math.round(units)) <= CLEAN && units >= 1 - CLEAN) {
    const n = Math.max(1, Math.round(units));
    out.push(
      strategy(n === 1 ? "direct" : "multi_lap", n, 0, n * unit, target, n === 1
        ? `run the ${r(unit)} m loop once`
        : `${n} laps of the ${r(unit)} m loop`),
    );
    return out;
  }

  const nLow = Math.floor(units);
  if (nLow >= 1) {
    // N whole laps, then a partial lap to finish. You cover exactly the target;
    // the awkwardness is the size of that partial relative to the rep.
    const partial = target - nLow * unit;
    out.push(
      strategy(
        "multi_lap",
        nLow,
        partial,
        target,
        target,
        `${nLow} lap${nLow > 1 ? "s" : ""} + ${r(partial)} m of the ${r(unit)} m loop`,
      ),
    );
    // N+1 whole laps, overshooting.
    const nHigh = nLow + 1;
    out.push(
      strategy(
        "multi_lap",
        nHigh,
        0,
        nHigh * unit,
        target,
        `${nHigh} laps of the ${r(unit)} m loop (overshoot)`,
      ),
    );
  } else {
    // The loop is longer than the target: run part of it.
    out.push(
      strategy(
        "partial_lap",
        0,
        target,
        target,
        target,
        `run ${r(target)} m of the ${r(unit)} m loop (partial lap)`,
        partialLapQuality(1 - units),
      ),
    );
  }
  return out;
}

/** Quality of a partial lap given the fraction of the loop left uncompleted. */
function partialLapQuality(fractionLeft: number): RepetitionQuality {
  if (fractionLeft <= CLEAN) return "exact";
  if (fractionLeft <= 0.15) return "slight-partial";
  if (fractionLeft <= 0.4) return "awkward-partial";
  return "too-long";
}

// --- straights & out-and-backs -----------------------------------------

function openStrategies(
  type: RouteType,
  unit: number,
  target: number,
): ExecutionStrategy[] {
  const out: ExecutionStrategy[] = [];
  const label = type === "out_and_back" ? "there-and-back" : "straight";

  if (unit >= target * (1 - CLEAN)) {
    // Long enough: run the target distance along it (turn round early for an
    // out-and-back), leaving the rest as spare.
    out.push(
      strategy("direct", 1, 0, target, target, `run ${r(target)} m of the ${r(unit)} m ${label}`),
    );
    return out;
  }

  if (unit >= target * 0.8) {
    // A touch short: run the whole thing.
    out.push(
      strategy("direct", 1, 0, unit, target, `run the whole ${r(unit)} m ${label} (${r(target - unit)} m short)`),
    );
  }

  if (type === "straight" && unit >= target / 2) {
    // Run out and back along the straight.
    out.push(
      strategy(
        "out_and_back",
        1,
        0,
        target,
        target,
        `run ${r(target / 2)} m out and back along the ${r(unit)} m straight`,
      ),
    );
  }

  // Fall back to shuttle repeats.
  const n = Math.max(2, Math.round(target / unit));
  out.push(
    strategy(
      "multi_lap",
      n,
      0,
      n * unit,
      target,
      `${n}× the ${r(unit)} m ${label} (shuttle)`,
    ),
  );
  return out;
}

// --- helpers -----------------------------------------------------------

function strategy(
  kind: ExecutionStrategyKind,
  unitRepeats: number,
  partialMeters: number,
  coveredMeters: number,
  target: number,
  summary: string,
  qualityOverride?: RepetitionQuality,
): ExecutionStrategy {
  const deviationMeters = Math.round(coveredMeters - target);
  const quality =
    qualityOverride ??
    classify(deviationMeters, partialMeters, target, kind, unitRepeats);
  return {
    kind,
    unitRepeats,
    coveredMeters: Math.round(coveredMeters),
    deviationMeters,
    partialMeters: Math.round(partialMeters),
    quality,
    summary,
  };
}

function classify(
  deviationMeters: number,
  partialMeters: number,
  target: number,
  kind: ExecutionStrategyKind,
  unitRepeats: number,
): RepetitionQuality {
  const dev = Math.abs(deviationMeters) / target;
  const par = partialMeters / target;
  if (dev <= CLEAN && par <= CLEAN) {
    return kind === "multi_lap" && unitRepeats >= 2 ? "clean-multi-lap" : "exact";
  }
  const worst = Math.max(dev, par);
  if (worst <= 0.15) return "slight-partial";
  if (worst <= 0.45) return "awkward-partial";
  return "too-long";
}

/** Ordering cost — lower is a better execution. Not a scoring weight. */
function cost(s: ExecutionStrategy): number {
  const q: Record<RepetitionQuality, number> = {
    exact: 0,
    "clean-multi-lap": 0.4,
    "slight-partial": 1.2,
    "awkward-partial": 2.4,
    "too-long": 3.5,
  };
  return q[s.quality] + Math.max(0, s.unitRepeats - 1) * 0.15;
}

function r(m: number): number {
  return Math.round(m / 5) * 5;
}
