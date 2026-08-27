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
}

/**
 * Thin HTTP transport for Overpass. Its only job is to POST Overpass QL and
 * return parsed JSON or a typed error — no query building, no normalisation.
 * That separation keeps the interesting logic (query, normalise) pure.
 */
export class OverpassClient implements OverpassGateway {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: OverpassClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async query(overpassQL: string): Promise<Result<unknown>> {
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
