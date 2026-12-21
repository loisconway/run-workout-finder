import { describe, expect, it } from "vitest";
import { type Result, type RunNetwork, ok } from "@/core";
import { loadDevNetwork, DEV_LOCATION, HAS_DEV_FIXTURE } from "@test/fixtures/real/load";
import type { Services } from "./container";
import { handleSessionRequest } from "./session-request";

const network = loadDevNetwork();

const services = {
  network: {
    async fetchNetwork(): Promise<Result<RunNetwork>> {
      return ok(network);
    },
  },
} as unknown as Services;

const START = { lat: DEV_LOCATION.lat, lng: DEV_LOCATION.lng };

const validWorkout = {
  source: "structured",
  steps: [
    {
      kind: "interval",
      target: { mode: "distance", distanceMeters: 800 },
      repeat: 5,
      recovery: { target: { mode: "time", durationSeconds: 60 } },
    },
  ],
};

describe("handleSessionRequest", () => {
  it("rejects a non-object body", async () => {
    const res = await handleSessionRequest(services, "nope");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe("invalid_input");
  });

  it("rejects a missing / malformed start", async () => {
    const res = await handleSessionRequest(services, { workout: validWorkout });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.message).toMatch(/start/);
  });

  it("rejects an unparseable workout", async () => {
    const res = await handleSessionRequest(services, {
      start: START,
      workout: { source: "structured", steps: [{ kind: "banana" }] },
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe("invalid_input");
  });

  it("rejects an unknown profile", async () => {
    const res = await handleSessionRequest(services, {
      start: START,
      workout: validWorkout,
      profile: "marathon",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.message).toMatch(/profile/);
  });

  it.skipIf(!HAS_DEV_FIXTURE)("plans up to 3 sessions on a valid request", async () => {
    const res = await handleSessionRequest(services, {
      start: START,
      workout: validWorkout,
      profile: "intervals",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.sessions.length).toBeGreaterThanOrEqual(1);
    expect(res.value.sessions.length).toBeLessThanOrEqual(3);
    expect(res.value.sessions[0]!.venue).toBeDefined();
  });

  it.skipIf(!HAS_DEV_FIXTURE)("honours a count", async () => {
    const res = await handleSessionRequest(services, {
      start: START,
      workout: validWorkout,
      count: 1,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.sessions).toHaveLength(1);
  });
});
