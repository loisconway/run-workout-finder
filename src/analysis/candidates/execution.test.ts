import { describe, expect, it } from "vitest";
import { computeExecution } from "./execution";

describe("computeExecution — loops, 800 m target", () => {
  const exec = (unit: number) => computeExecution("loop", unit, 800);

  it("800 m loop → run it once, exact", () => {
    const e = exec(800);
    expect(e.best.kind).toBe("direct");
    expect(e.best.quality).toBe("exact");
    expect(e.best.unitRepeats).toBe(1);
    expect(e.best.deviationMeters).toBe(0);
  });

  it("400 m loop → 2 laps, clean multi-lap", () => {
    const e = exec(400);
    expect(e.best.kind).toBe("multi_lap");
    expect(e.best.unitRepeats).toBe(2);
    expect(e.best.quality).toBe("clean-multi-lap");
    expect(e.best.coveredMeters).toBe(800);
  });

  it("600 m loop → offers '1 lap + 200 m partial' and '2 laps overshoot'", () => {
    const e = exec(600);
    const kinds = e.strategies.map((s) => `${s.unitRepeats}:${s.partialMeters}:${s.deviationMeters}`);
    expect(kinds).toContain("1:200:0"); // 1 lap + 200 m
    expect(kinds).toContain("2:0:400"); // 2 laps, +400 m
    expect(e.best.quality).toBe("awkward-partial");
  });

  it("750 m loop → slight partial (1.07 laps)", () => {
    expect(exec(750).best.quality).toBe("slight-partial");
  });

  it("1600 m loop → partial lap, too long", () => {
    const e = exec(1600);
    expect(e.best.kind).toBe("partial_lap");
    expect(e.best.quality).toBe("too-long");
  });
});

describe("computeExecution — open routes, 800 m target", () => {
  it("1000 m straight → direct, run 800 m of it", () => {
    const e = computeExecution("straight", 1000, 800);
    expect(e.best.kind).toBe("direct");
    expect(e.best.quality).toBe("exact");
  });

  it("400 m straight → run out and back along it", () => {
    const e = computeExecution("straight", 400, 800);
    expect(e.strategies.some((s) => s.kind === "out_and_back")).toBe(true);
    expect(e.best.coveredMeters).toBe(800);
    expect(e.best.deviationMeters).toBe(0);
  });

  it("1100 m out-and-back → direct, turn around early", () => {
    expect(computeExecution("out_and_back", 1100, 800).best.kind).toBe("direct");
  });

  it("always returns at least one strategy", () => {
    expect(computeExecution("straight", 120, 800).strategies.length).toBeGreaterThanOrEqual(1);
  });
});
