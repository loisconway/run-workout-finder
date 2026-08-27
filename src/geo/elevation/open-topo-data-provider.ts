import {
  type ElevationProvider,
  type ElevationSample,
  type LatLng,
  type Result,
  appError,
  err,
  ok,
} from "@/core";

export interface OpenTopoDataOptions {
  baseUrl: string; // e.g. https://api.opentopodata.org/v1
  dataset: string; // e.g. aster30m
  userAgent: string;
  /** Max points per request (Open-Topo-Data public limit is 100). */
  batchSize?: number;
  /** Minimum gap between requests, ms (public instance allows 1/s). Default 0. */
  minIntervalMs?: number;
  fetchImpl?: typeof fetch;
}

interface OtdResponse {
  status: string;
  results?: Array<{ elevation: number | null; location: { lat: number; lng: number } }>;
}

/**
 * `ElevationProvider` backed by Open-Topo-Data. Elevation is treated as
 * approximate throughout the app; this adapter just returns raw samples and
 * `null` where the model has no value.
 */
export class OpenTopoDataProvider implements ElevationProvider {
  private readonly fetchImpl: typeof fetch;
  private readonly batchSize: number;
  private readonly minIntervalMs: number;

  constructor(private readonly opts: OpenTopoDataOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.batchSize = opts.batchSize ?? 100;
    this.minIntervalMs = opts.minIntervalMs ?? 0;
  }

  async sample(points: LatLng[]): Promise<Result<ElevationSample[]>> {
    const out: ElevationSample[] = [];
    for (let i = 0; i < points.length; i += this.batchSize) {
      if (i > 0 && this.minIntervalMs > 0) {
        await new Promise((r) => setTimeout(r, this.minIntervalMs));
      }
      const batch = points.slice(i, i + this.batchSize);
      const locations = batch.map((p) => `${p.lat},${p.lng}`).join("|");
      const url = `${this.opts.baseUrl}/${this.opts.dataset}?locations=${encodeURIComponent(
        locations,
      )}`;
      try {
        const res = await this.fetchImpl(url, {
          headers: { "User-Agent": this.opts.userAgent, Accept: "application/json" },
        });
        if (res.status === 429) {
          return err(appError("upstream_rate_limited", "Elevation API rate limited"));
        }
        if (!res.ok) {
          return err(appError("upstream_unavailable", `Elevation HTTP ${res.status}`));
        }
        const body = (await res.json()) as OtdResponse;
        if (body.status !== "OK" || !body.results) {
          return err(appError("upstream_malformed", "Elevation response not OK"));
        }
        body.results.forEach((r, j) => {
          out.push({ at: batch[j]!, elevationMeters: r.elevation });
        });
      } catch (cause) {
        return err(appError("upstream_unavailable", "Elevation request failed", cause));
      }
    }
    return ok(out);
  }
}
