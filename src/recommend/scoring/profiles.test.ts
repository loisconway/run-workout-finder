import { describe, expect, it } from "vitest";
import type { ScoringDimensionKey } from "@/core";
import { SCORING_DIMENSIONS } from "./dimensions";
import { INTERVALS_PROFILE, PROFILES, TEMPO_PROFILE, resolveProfile } from "./profiles";

const DIMENSION_KEYS = SCORING_DIMENSIONS.map((d) => d.key);

describe("scoring profiles", () => {
  it("every profile weights exactly the documented dimensions", () => {
    for (const p of Object.values(PROFILES)) {
      expect(Object.keys(p.weights).sort()).toEqual([...DIMENSION_KEYS].sort());
    }
  });

  it("intervals reflects the stated priority: execution + simplicity + interruptions + flatness lead", () => {
    const w = INTERVALS_PROFILE.weights;
    const lead: ScoringDimensionKey[] = ["execution", "flatness", "simplicity", "interruptions"];
    const minor: ScoringDimensionKey[] = ["green_context", "proximity", "recovery", "surface"];
    const minLead = Math.min(...lead.map((k) => w[k]));
    const maxMinor = Math.max(...minor.map((k) => w[k]));
    expect(minLead).toBeGreaterThan(maxMinor);
  });

  it("recovery is enabled but small in intervals", () => {
    expect(INTERVALS_PROFILE.weights.recovery).toBeGreaterThan(0);
    expect(INTERVALS_PROFILE.weights.recovery).toBeLessThan(INTERVALS_PROFILE.weights.execution / 3);
  });

  it("green context cannot dominate — its weight is a small fraction of the total", () => {
    const total = Object.values(INTERVALS_PROFILE.weights).reduce((s, x) => s + x, 0);
    expect(INTERVALS_PROFILE.weights.green_context / total).toBeLessThan(0.08);
  });

  it("resolveProfile defaults to intervals and rejects unknown names", () => {
    expect(resolveProfile().name).toBe("intervals");
    expect(resolveProfile("tempo")).toBe(TEMPO_PROFILE);
    expect(() => resolveProfile("marathon")).toThrow();
  });
});
