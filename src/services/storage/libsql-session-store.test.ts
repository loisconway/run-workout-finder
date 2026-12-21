import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeSessionPlan } from "@test/fixtures/session-plan";
import { LibsqlSessionStore } from "./libsql-session-store";

let store: LibsqlSessionStore;

beforeEach(() => {
  store = new LibsqlSessionStore({ url: ":memory:" });
});

afterEach(() => {
  store.close();
});

const save = (id: string, owner: string, createdAt: number, name = id) =>
  store.save({ id, ownerKeyHash: owner, name, createdAt, plan: makeSessionPlan() });

describe("LibsqlSessionStore", () => {
  it("applies migrations and round-trips a plan", async () => {
    const saved = await save("s1", "owner-a", 1000, "Tuesday reps");
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value).toMatchObject({
      id: "s1",
      name: "Tuesday reps",
      createdAt: 1000,
      distanceMeters: 800,
      estimatedDurationSeconds: 240,
      description: "loop · 400 m × 2",
    });

    const got = await store.get("s1");
    expect(got.ok && got.value?.plan).toEqual(makeSessionPlan());
  });

  it("returns null for an unknown id", async () => {
    const got = await store.get("missing");
    expect(got).toEqual({ ok: true, value: null });
  });

  it("lists only the owner's sessions, newest first, without the plan", async () => {
    await save("old", "owner-a", 1000);
    await save("new", "owner-a", 3000);
    await save("other", "owner-b", 2000);

    const list = await store.listByOwner("owner-a", 10);
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.value.map((s) => s.id)).toEqual(["new", "old"]);
    expect(list.value[0]).not.toHaveProperty("plan");
  });

  it("honours the list limit", async () => {
    for (let i = 0; i < 5; i++) await save(`s${i}`, "owner-a", i);
    const list = await store.listByOwner("owner-a", 2);
    expect(list.ok && list.value.map((s) => s.id)).toEqual(["s4", "s3"]);
  });

  it("deletes only for the owner", async () => {
    await save("s1", "owner-a", 1000);

    expect(await store.delete("s1", "owner-b")).toEqual({ ok: true, value: false });
    expect(await store.get("s1")).toMatchObject({ ok: true, value: { id: "s1" } });

    expect(await store.delete("s1", "owner-a")).toEqual({ ok: true, value: true });
    expect(await store.get("s1")).toEqual({ ok: true, value: null });
  });

  it("reports a duplicate id as storage_unavailable rather than throwing", async () => {
    await save("dup", "owner-a", 1000);
    const again = await save("dup", "owner-a", 2000);
    expect(again.ok).toBe(false);
    if (again.ok) return;
    expect(again.error.kind).toBe("storage_unavailable");
  });
});
