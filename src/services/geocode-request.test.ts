import { describe, expect, it, vi } from "vitest";
import { type GeocodeResult, type Geocoder, type LatLng, type Result, ok } from "@/core";
import { handleGeocodeRequest, handleReverseGeocodeRequest } from "./geocode-request";

function fakeGeocoder(results: GeocodeResult[] = [], reverseResult: GeocodeResult | null = null) {
  const search = vi.fn(
    async (_q: string, _near?: LatLng): Promise<Result<GeocodeResult[]>> => ok(results),
  );
  const reverse = vi.fn(async (_at: LatLng): Promise<Result<GeocodeResult | null>> =>
    ok(reverseResult),
  );
  const geocoder: Geocoder = { search, reverse };
  return { geocoder, search, reverse };
}

describe("handleGeocodeRequest", () => {
  it("rejects a null / too-short query", async () => {
    const { geocoder } = fakeGeocoder();
    expect((await handleGeocodeRequest(geocoder, null)).ok).toBe(false);
    expect((await handleGeocodeRequest(geocoder, " a ")).ok).toBe(false);
  });

  it("trims and forwards the query, passing the bias point through", async () => {
    const { geocoder, search } = fakeGeocoder([
      { label: "Hyde Park, London", at: { lat: 51.507, lng: -0.165 } },
    ]);
    const near = { lat: 51.5, lng: -0.1 };
    const res = await handleGeocodeRequest(geocoder, "  hyde park  ", near);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toHaveLength(1);
    expect(search).toHaveBeenCalledWith("hyde park", near);
  });
});

describe("handleReverseGeocodeRequest", () => {
  it("rejects a missing or non-finite point", async () => {
    const { geocoder } = fakeGeocoder();
    expect((await handleReverseGeocodeRequest(geocoder, undefined)).ok).toBe(false);
    expect(
      (await handleReverseGeocodeRequest(geocoder, { lat: NaN, lng: -0.1 })).ok,
    ).toBe(false);
  });

  it("forwards a valid point to the geocoder", async () => {
    const found = { label: "Hyde Park, London", at: { lat: 51.507, lng: -0.165 } };
    const { geocoder, reverse } = fakeGeocoder([], found);
    const at = { lat: 51.507, lng: -0.165 };
    const res = await handleReverseGeocodeRequest(geocoder, at);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(found);
    expect(reverse).toHaveBeenCalledWith(at);
  });
});
