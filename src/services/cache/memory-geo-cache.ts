import type { GeoCache } from "@/core";

interface Entry {
  value: unknown;
  expiresAt: number | null;
}

/**
 * Process-memory cache. Fine for development and for a single long-lived
 * server process. Swap for a `fs` or `kv` driver later without touching
 * callers — they depend on the `GeoCache` port, not this class.
 *
 * `now` is injectable so tests can control expiry without real time.
 */
export class MemoryGeoCache implements GeoCache {
  private readonly store = new Map<string, Entry>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt:
        ttlSeconds === undefined ? null : this.now() + ttlSeconds * 1000,
    });
  }

  /** Test / diagnostics helper. */
  size(): number {
    return this.store.size;
  }
}
