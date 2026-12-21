import { describe, expect, it, vi } from "vitest";
import type { GeoCache, OverpassGateway, Result } from "@/core";
import { ok } from "@/core";
import { OsmNetworkProvider } from "./osm-network-provider";

const BBOX = { north: 51.51, south: 51.5, east: -0.16, west: -0.17 };

function fakeCache(): GeoCache {
  const store = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => store.get(key) as T | undefined,
    set: async <T>(key: string, value: T) => {
      store.set(key, value);
    },
  };
}

/** Never stores anything — isolates a test from caching so it can observe
 * the provider's own in-flight de-dupe behaviour alone. */
function noCache(): GeoCache {
  return {
    get: async () => undefined,
    set: async () => {},
  };
}

/** A gateway whose `query` doesn't resolve until `resolve` is called, so a test
 * can observe how many concurrent callers piled up before it settles. */
function deferredGateway() {
  let resolve!: (raw: unknown) => void;
  let queryCalls = 0;
  const gateway: OverpassGateway = {
    query: () =>
      new Promise<Result<unknown>>((res) => {
        queryCalls++;
        resolve = (raw: unknown) => res(ok(raw));
      }),
  };
  return {
    gateway,
    calls: () => queryCalls,
    resolve: (raw: unknown) => resolve(raw),
  };
}

describe("OsmNetworkProvider", () => {
  it("shares one Overpass query between concurrent requests for the same tile", async () => {
    const d = deferredGateway();
    const provider = new OsmNetworkProvider({
      gateway: d.gateway,
      cache: fakeCache(),
      endpointLabel: "test",
      overpassTimeoutSeconds: 25,
      cacheTtlSeconds: 60,
    });

    const first = provider.fetchNetwork(BBOX);
    const second = provider.fetchNetwork(BBOX);
    // Let both calls run past their `cache.get` await and reach `gateway.query`
    // (second should find the first's in-flight promise and share it) before
    // resolving that query.
    await Promise.resolve();
    d.resolve({ elements: [] });

    const [a, b] = await Promise.all([first, second]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(d.calls()).toBe(1);
  });

  it("queries again once the in-flight request has settled", async () => {
    const query = vi.fn().mockResolvedValue(ok({ elements: [] }));
    const provider = new OsmNetworkProvider({
      gateway: { query },
      cache: noCache(),
      endpointLabel: "test",
      overpassTimeoutSeconds: 25,
      cacheTtlSeconds: 60,
    });

    const a = await provider.fetchNetwork(BBOX);
    const b = await provider.fetchNetwork(BBOX);
    expect(a.ok && b.ok).toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("serves a cache hit without calling the gateway", async () => {
    const query = vi.fn().mockResolvedValue(ok({ elements: [] }));
    const provider = new OsmNetworkProvider({
      gateway: { query },
      cache: fakeCache(),
      endpointLabel: "test",
      overpassTimeoutSeconds: 25,
      cacheTtlSeconds: 60,
    });

    await provider.fetchNetwork(BBOX);
    await provider.fetchNetwork(BBOX);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
