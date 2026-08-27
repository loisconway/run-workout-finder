import {
  type BBox,
  type GeocodeResult,
  type Geocoder,
  type LatLng,
  type Result,
  appError,
  err,
  ok,
} from "@/core";

export interface NominatimOptions {
  baseUrl: string; // e.g. https://nominatim.openstreetmap.org
  userAgent: string; // required by the Nominatim usage policy
  fetchImpl?: typeof fetch;
}

interface NominatimPlace {
  display_name: string;
  lat: string;
  lon: string;
  boundingbox?: [string, string, string, string]; // [south, north, west, east]
}

function toBBox(bb: NominatimPlace["boundingbox"]): BBox | undefined {
  if (!bb) return undefined;
  return {
    south: Number.parseFloat(bb[0]),
    north: Number.parseFloat(bb[1]),
    west: Number.parseFloat(bb[2]),
    east: Number.parseFloat(bb[3]),
  };
}

/** `Geocoder` backed by Nominatim. Forward + reverse search. */
export class NominatimGeocoder implements Geocoder {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: NominatimOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private headers() {
    return { "User-Agent": this.opts.userAgent, Accept: "application/json" };
  }

  async search(query: string, near?: LatLng): Promise<Result<GeocodeResult[]>> {
    const params = new URLSearchParams({
      q: query,
      format: "jsonv2",
      limit: "5",
      addressdetails: "0",
    });
    if (near) {
      // Gently bias results toward the user without hard-filtering.
      params.set("viewbox", `${near.lng - 0.1},${near.lat + 0.1},${near.lng + 0.1},${near.lat - 0.1}`);
    }
    try {
      const res = await this.fetchImpl(`${this.opts.baseUrl}/search?${params}`, {
        headers: this.headers(),
      });
      if (!res.ok) return err(appError("upstream_unavailable", `Nominatim HTTP ${res.status}`));
      const places = (await res.json()) as NominatimPlace[];
      return ok(
        places.map((p) => {
          const bbox = toBBox(p.boundingbox);
          return {
            label: p.display_name,
            at: { lat: Number.parseFloat(p.lat), lng: Number.parseFloat(p.lon) },
            ...(bbox ? { bbox } : {}),
          };
        }),
      );
    } catch (cause) {
      return err(appError("upstream_unavailable", "Nominatim request failed", cause));
    }
  }

  async reverse(at: LatLng): Promise<Result<GeocodeResult | null>> {
    const params = new URLSearchParams({
      lat: String(at.lat),
      lon: String(at.lng),
      format: "jsonv2",
    });
    try {
      const res = await this.fetchImpl(`${this.opts.baseUrl}/reverse?${params}`, {
        headers: this.headers(),
      });
      if (!res.ok) return err(appError("upstream_unavailable", `Nominatim HTTP ${res.status}`));
      const p = (await res.json()) as NominatimPlace | { error: unknown };
      if ("error" in p) return ok(null);
      const bbox = toBBox(p.boundingbox);
      return ok({
        label: p.display_name,
        at: { lat: Number.parseFloat(p.lat), lng: Number.parseFloat(p.lon) },
        ...(bbox ? { bbox } : {}),
      });
    } catch (cause) {
      return err(appError("upstream_unavailable", "Nominatim request failed", cause));
    }
  }
}
