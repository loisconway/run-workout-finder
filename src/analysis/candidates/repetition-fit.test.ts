import { describe, expect, it } from "vitest";
import { computeRepetitionFit } from "./repetition-fit";

describe("computeRepetitionFit — loops, target 800", () => {
  const fit = (unit: number) => computeRepetitionFit("loop", unit, 800);

  it("800 m loop → 1 lap, exact", () => {
    const f = fit(800);
    expect(f.lapsPerRep).toBe(1);
    expect(f.quality).toBe("exact");
    expect(f.cleanRepetition).toBe(true);
    expect(f.partialLapMeters).toBe(0);
  });

  it("400 m loop → 2 laps, clean", () => {
    const f = fit(400);
    expect(f.lapsPerRep).toBe(2);
    expect(f.nearestWholeLaps).toBe(2);
    expect(f.quality).toBe("clean-multi-lap");
    expect(f.cleanRepetition).toBe(true);
  });

  it("600 m loop → 1.33 laps, awkward partial", () => {
    const f = fit(600);
    expect(f.lapsPerRep).toBeCloseTo(1.33, 2);
    expect(f.quality).toBe("awkward-partial");
    expect(f.cleanRepetition).toBe(false);
    expect(f.partialLapMeters).toBe(200); // one whole lap leaves 200 m
  });

  it("750 m loop → 1.07 laps, slight partial", () => {
    const f = fit(750);
    expect(f.lapsPerRep).toBeCloseTo(1.07, 2);
    expect(f.quality).toBe("slight-partial");
  });

  it("1600 m loop → 0.5 laps, too long (must stop part-way round)", () => {
    const f = fit(1600);
    expect(f.lapsPerRep).toBe(0.5);
    expect(f.quality).toBe("too-long");
  });
});

describe("computeRepetitionFit — open routes", () => {
  it("a 1000 m straight for an 800 m rep is exact (run the target along it)", () => {
    const f = computeRepetitionFit("straight", 1000, 800);
    expect(f.quality).toBe("exact");
  });

  it("a 400 m straight for an 800 m rep is 2 clean lengths", () => {
    const f = computeRepetitionFit("straight", 400, 800);
    expect(f.nearestWholeLaps).toBe(2);
    expect(f.quality).toBe("clean-multi-lap");
  });

  it("an 1100 m out-and-back for an 800 m rep is exact (turn around early)", () => {
    expect(computeRepetitionFit("out_and_back", 1100, 800).quality).toBe("exact");
  });
});
