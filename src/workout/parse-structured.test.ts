import { describe, expect, it } from "vitest";
import { parseWorkout } from "./parse-structured";

const valid = {
  steps: [
    { kind: "warmup", target: { mode: "distance", distanceMeters: 2000 } },
    { kind: "interval", target: { mode: "distance", distanceMeters: 800 }, repeat: 5 },
    { kind: "cooldown", target: { mode: "distance", distanceMeters: 2000 } },
  ],
};

describe("parseWorkout", () => {
  it("accepts a well-formed structured workout and defaults repeat to 1", () => {
    const r = parseWorkout(valid);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.steps).toHaveLength(3);
    expect(r.value.steps[0]!.repeat).toBe(1);
    expect(r.value.steps[1]!.repeat).toBe(5);
    expect(r.value.source).toBe("structured");
  });

  it("rejects an unknown step kind", () => {
    const r = parseWorkout({ steps: [{ kind: "sprintz", target: { mode: "distance", distanceMeters: 100 } }] });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("invalid_input");
  });

  it("rejects a non-positive distance", () => {
    const r = parseWorkout({ steps: [{ kind: "steady", target: { mode: "distance", distanceMeters: 0 } }] });
    expect(r.ok).toBe(false);
  });

  it("rejects an empty step list", () => {
    expect(parseWorkout({ steps: [] }).ok).toBe(false);
  });

  it("accepts time-based steps", () => {
    const r = parseWorkout({ steps: [{ kind: "tempo", target: { mode: "time", durationSeconds: 1200 } }] });
    expect(r.ok).toBe(true);
  });

  it("preserves rawText and marks natural-language source", () => {
    const r = parseWorkout({ ...valid, source: "natural-language", rawText: "2k wu, 5x800, 2k cd" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.source).toBe("natural-language");
    expect(r.value.rawText).toBe("2k wu, 5x800, 2k cd");
  });

  it("validates pace bounds when present", () => {
    const bad = parseWorkout({
      steps: [{ kind: "interval", target: { mode: "distance", distanceMeters: 800 }, paceSecPerKm: { min: -1 } }],
    });
    expect(bad.ok).toBe(false);
  });

  it("parses an embedded recovery on a work step", () => {
    const r = parseWorkout({
      steps: [
        {
          kind: "interval",
          target: { mode: "distance", distanceMeters: 800 },
          repeat: 5,
          recovery: { target: { mode: "time", durationSeconds: 60 }, effort: "jog" },
        },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.steps[0]!.recovery).toEqual({
      target: { mode: "time", durationSeconds: 60 },
      effort: "jog",
    });
  });

  it("rejects an unknown recovery effort", () => {
    const r = parseWorkout({
      steps: [
        {
          kind: "interval",
          target: { mode: "distance", distanceMeters: 400 },
          recovery: { target: { mode: "distance", distanceMeters: 200 }, effort: "sprint" },
        },
      ],
    });
    expect(r.ok).toBe(false);
  });
});
