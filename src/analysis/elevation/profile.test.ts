import { describe, expect, it } from "vitest";
import type { Path } from "@/core";
import { buildElevationProfile } from "./profile";

// ~100 m spacing along a straight west–east line.
const path: Path = Array.from({ length: 11 }, (_, i) => ({
  lat: 52.2,
  lng: 0.1 + i * 0.00147,
}));

describe("buildElevationProfile", () => {
  it("reports a flat band for level ground", () => {
    const p = buildElevationProfile(path, Array(11).fill(10));
    expect(p.gainMeters).toBe(0);
    expect(p.gradient.band).toBe("flat");
  });

  it("measures climb on a rising profile and reports a range not a point", () => {
    const elevs = path.map((_, i) => 10 + i * 2); // +2 m per ~100 m ≈ 2%
    const p = buildElevationProfile(path, elevs);
    expect(p.gainMeters).toBeGreaterThan(10);
    expect(p.gradient.avgAbsPercent).toBeGreaterThan(1);
    expect(p.gradient.uncertaintyPercent).toBeGreaterThan(0);
  });

  it("marks quality when many samples are missing", () => {
    const elevs: Array<number | null> = [10, null, null, null, null, null, null, null, 12, 13, 14];
    const p = buildElevationProfile(path, elevs);
    expect(p.quality).toBe("sparse");
    // nulls are interpolated, not treated as 0
    expect(Math.min(...p.elevationsMeters)).toBeGreaterThan(5);
  });

  it("handles all-unknown elevation without throwing", () => {
    const p = buildElevationProfile(path, Array(11).fill(null));
    expect(p.quality).toBe("unknown");
    expect(p.gainMeters).toBe(0);
  });
});
