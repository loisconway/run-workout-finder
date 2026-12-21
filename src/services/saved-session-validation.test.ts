import { describe, expect, it } from "vitest";
import { makeSessionPlan } from "@test/fixtures/session-plan";
import { MAX_PLAN_POINTS, validateSessionPlan } from "./saved-session-validation";

function errorOf(value: unknown): string {
  const r = validateSessionPlan(value);
  if (r.ok) throw new Error("expected validation to fail");
  expect(r.error.kind).toBe("invalid_input");
  return r.error.message;
}

describe("validateSessionPlan", () => {
  it("accepts a complete plan", () => {
    expect(validateSessionPlan(makeSessionPlan()).ok).toBe(true);
  });

  it("accepts a plan with no venue (continuous run)", () => {
    const { venue: _venue, ...plan } = makeSessionPlan();
    expect(validateSessionPlan(plan).ok).toBe(true);
  });

  it("rejects non-objects", () => {
    expect(errorOf(null)).toBe("plan must be an object");
    expect(errorOf([])).toBe("plan must be an object");
  });

  it("names the offending field", () => {
    const plan = makeSessionPlan();
    (plan.start as { lat: unknown }).lat = "51.5";
    expect(errorOf(plan)).toMatch(/^plan\.start\.lat /);
  });

  it("rejects out-of-range coordinates in geometry", () => {
    const plan = makeSessionPlan({ geometry: [{ lat: 91, lng: 0 }] });
    expect(errorOf(plan)).toMatch(/^plan\.geometry\[0\] is out of range/);
  });

  it("rejects an unknown section kind", () => {
    const plan = makeSessionPlan();
    (plan.sections[0] as { kind: string }).kind = "sprint";
    expect(errorOf(plan)).toMatch(/^plan\.sections\[0\]\.kind /);
  });

  it("rejects an empty section list", () => {
    expect(errorOf(makeSessionPlan({ sections: [] }))).toMatch(/^plan\.sections /);
  });

  it("rejects over-long labels", () => {
    const plan = makeSessionPlan();
    plan.sections[0]!.label = "x".repeat(201);
    expect(errorOf(plan)).toMatch(/^plan\.sections\[0\]\.label /);
  });

  it("caps total geometry points across the plan", () => {
    const pt = { lat: 51.5, lng: -0.1 };
    const plan = makeSessionPlan({ geometry: Array.from({ length: MAX_PLAN_POINTS + 1 }, () => pt) });
    expect(errorOf(plan)).toMatch(/points/);
  });
});
