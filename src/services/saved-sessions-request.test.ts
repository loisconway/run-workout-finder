import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeSessionPlan } from "@test/fixtures/session-plan";
import { LibsqlSessionStore } from "./storage/libsql-session-store";
import {
  MAX_NAME_LENGTH,
  handleDeleteSession,
  handleGetSession,
  handleListSessions,
  handleSaveSession,
  hashOwnerKey,
  isValidSessionId,
  newOwnerKey,
  newSessionId,
  parseOwnerKey,
} from "./saved-sessions-request";

let store: LibsqlSessionStore;
const alice = newOwnerKey();
const bob = newOwnerKey();

beforeEach(() => {
  store = new LibsqlSessionStore({ url: ":memory:" });
});

afterEach(() => {
  store.close();
});

async function saveAs(owner: string, body: unknown = { plan: makeSessionPlan() }) {
  const r = await handleSaveSession(store, owner, body);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

describe("ids and owner keys", () => {
  it("generates ids and keys of the expected shape", () => {
    expect(isValidSessionId(newSessionId())).toBe(true);
    expect(parseOwnerKey(newOwnerKey())).toBeDefined();
  });

  it("rejects malformed ids and cookie values", () => {
    expect(isValidSessionId("../etc/passwd")).toBe(false);
    expect(isValidSessionId("short")).toBe(false);
    expect(parseOwnerKey(undefined)).toBeUndefined();
    expect(parseOwnerKey("not-a-key")).toBeUndefined();
  });

  it("hashes owner keys (never stores them raw)", () => {
    expect(hashOwnerKey(alice)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOwnerKey(alice)).not.toContain(alice);
  });
});

describe("handleSaveSession", () => {
  it("saves with a trimmed name", async () => {
    const saved = await saveAs(alice, { plan: makeSessionPlan(), name: "  Track   Tuesday " });
    expect(saved.name).toBe("Track Tuesday");
    expect(isValidSessionId(saved.id)).toBe(true);
  });

  it("defaults the name from distance", async () => {
    expect((await saveAs(alice)).name).toBe("0.8 km session");
    expect((await saveAs(alice, { plan: makeSessionPlan(), name: "   " })).name).toBe(
      "0.8 km session",
    );
  });

  it("rejects a bad body, name or plan", async () => {
    const bad = [
      "nope",
      { plan: makeSessionPlan(), name: 42 },
      { plan: makeSessionPlan(), name: "x".repeat(MAX_NAME_LENGTH + 1) },
      { plan: { sections: [] } },
      {},
    ];
    for (const body of bad) {
      const r = await handleSaveSession(store, alice, body);
      expect(r.ok, JSON.stringify(body).slice(0, 60)).toBe(false);
      if (!r.ok) expect(r.error.kind).toBe("invalid_input");
    }
  });
});

describe("listing, reading and deleting", () => {
  it("lists nothing without an owner key", async () => {
    await saveAs(alice);
    expect(await handleListSessions(store, undefined)).toEqual({ ok: true, value: [] });
  });

  it("lists only the caller's sessions", async () => {
    const mine = await saveAs(alice);
    await saveAs(bob);
    const list = await handleListSessions(store, alice);
    expect(list.ok && list.value.map((s) => s.id)).toEqual([mine.id]);
  });

  it("lets anyone with the id read a session", async () => {
    const saved = await saveAs(alice);
    const got = await handleGetSession(store, saved.id);
    expect(got.ok && got.value.plan).toEqual(makeSessionPlan());
  });

  it("reports unknown or malformed ids as not_found", async () => {
    for (const id of [newSessionId(), "bad id"]) {
      const r = await handleGetSession(store, id);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.kind).toBe("not_found");
    }
  });

  it("only the owner can delete; others get not_found", async () => {
    const saved = await saveAs(alice);

    for (const who of [bob, undefined]) {
      const r = await handleDeleteSession(store, saved.id, who);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.kind).toBe("not_found");
    }
    expect((await handleGetSession(store, saved.id)).ok).toBe(true);

    expect((await handleDeleteSession(store, saved.id, alice)).ok).toBe(true);
    expect((await handleGetSession(store, saved.id)).ok).toBe(false);
  });
});
