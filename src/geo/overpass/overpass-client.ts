import {
  type OverpassGateway,
  type Result,
  appError,
  err,
  ok,
} from "@/core";

export interface OverpassClientOptions {
  endpoint: string;
  userAgent: string;
  timeoutMs: number;
  /** Injectable for tests. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Injectable for tests, to skip real backoff waits. Defaults to setTimeout. */
  delayImpl?: (ms: number) => Promise<void>;
}

/** Backoff before each retry, ms. Only `upstream_rate_limited` (Overpass HTTP 429/504,
 * both meaning "busy, try later") is retried — never on malformed responses or our own
 * timeout. A single retry, since `timeoutMs` bounds each attempt and the session
 * route's `maxDuration` bounds the whole request across all attempts — two full
 * `timeoutMs`-length attempts can already approach that budget. */
const RETRY_BACKOFF_MS = [500];

function defaultDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Thin HTTP transport for Overpass. Its only job is to POST Overpass QL and
 * return parsed JSON or a typed error — no query building, no normalisation.
 * That separation keeps the interesting logic (query, normalise) pure.
 */
export class OverpassClient implements OverpassGateway {
  private readonly fetchImpl: typeof fetch;
  private readonly delayImpl: (ms: number) => Promise<void>;

  constructor(private readonly opts: OverpassClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.delayImpl = opts.delayImpl ?? defaultDelay;
  }

  async query(overpassQL: string): Promise<Result<unknown>> {
    for (let attempt = 0; ; attempt++) {
      const result = await this.doQuery(overpassQL);
      if (result.ok || result.error.kind !== "upstream_rate_limited") return result;
      const backoff = RETRY_BACKOFF_MS[attempt];
      if (backoff === undefined) return result;
      await this.delayImpl(backoff);
    }
  }

  private async doQuery(overpassQL: string): Promise<Result<unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs);
    try {
      const res = await this.fetchImpl(this.opts.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": this.opts.userAgent,
          Accept: "application/json",
        },
        body: "data=" + encodeURIComponent(overpassQL),
        signal: controller.signal,
      });

      if (res.status === 429 || res.status === 504) {
        return err(
          appError("upstream_rate_limited", `Overpass busy (HTTP ${res.status})`),
        );
      }
      if (!res.ok) {
        return err(
          appError("upstream_unavailable", `Overpass HTTP ${res.status}`),
        );
      }
      try {
        return ok((await res.json()) as unknown);
      } catch (cause) {
        return err(appError("upstream_malformed", "Overpass returned non-JSON", cause));
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") {
        return err(appError("timeout", "Overpass request timed out"));
      }
      return err(appError("upstream_unavailable", "Overpass request failed", cause));
    } finally {
      clearTimeout(timer);
    }
  }
}
