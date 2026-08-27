import { describe, expect, it } from "vitest";
import { MemoryGeoCache } from "./memory-geo-cache";

describe("MemoryGeoCache", () => {
  it("stores and retrieves values", async () => {
    const cache = new MemoryGeoCache();
    await cache.set("k", { n: 1 });
    expect(await cache.get<{ n: number }>("k")).toEqual({ n: 1 });
  });

  it("returns undefined for missing keys", async () => {
    const cache = new MemoryGeoCache();
    expect(await cache.get("nope")).toBeUndefined();
  });

  it("expires entries past their ttl using the injected clock", async () => {
    let now = 1_000_000;
    const cache = new MemoryGeoCache(() => now);
    await cache.set("k", "v", 60);
    now += 59_000;
    expect(await cache.get("k")).toBe("v");
    now += 2_000;
    expect(await cache.get("k")).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it("keeps entries with no ttl indefinitely", async () => {
    let now = 0;
    const cache = new MemoryGeoCache(() => now);
    await cache.set("k", "v");
    now += 10 ** 12;
    expect(await cache.get("k")).toBe("v");
  });
});
