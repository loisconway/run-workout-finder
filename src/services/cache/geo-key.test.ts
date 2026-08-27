import { describe, expect, it } from "vitest";
import { geoTileFor, geoTileForBBox, radiusBucketMeters } from "./geo-key";
import { bboxAround } from "@/core";

describe("radiusBucketMeters", () => {
  it("rounds up to the next bucket", () => {
    expect(radiusBucketMeters(300)).toBe(500);
    expect(radiusBucketMeters(500)).toBe(500);
    expect(radiusBucketMeters(501)).toBe(1000);
    expect(radiusBucketMeters(99_999)).toBe(4000);
  });
});

describe("geoTileFor", () => {
  it("gives the same key for nearby points within the same grid cell", () => {
    const a = geoTileFor({ lat: 52.2013, lng: 0.1187 }, 800);
    const b = geoTileFor({ lat: 52.2029, lng: 0.1211 }, 800);
    expect(a.key).toBe(b.key);
  });

  it("gives different keys across grid cells", () => {
    const a = geoTileFor({ lat: 52.201, lng: 0.101 }, 800);
    const b = geoTileFor({ lat: 52.251, lng: 0.101 }, 800);
    expect(a.key).not.toBe(b.key);
  });

  it("encodes the radius bucket in the key", () => {
    const small = geoTileFor({ lat: 52.2, lng: 0.1 }, 400);
    const large = geoTileFor({ lat: 52.2, lng: 0.1 }, 3000);
    expect(small.key).toContain("r500");
    expect(large.key).toContain("r4000");
    expect(small.key).not.toBe(large.key);
  });
});

describe("geoTileForBBox", () => {
  it("derives a stable tile from a bbox", () => {
    const box = bboxAround({ lat: 52.2, lng: 0.1 }, 900);
    const t1 = geoTileForBBox(box);
    const t2 = geoTileForBBox(bboxAround({ lat: 52.2, lng: 0.1 }, 900));
    expect(t1.key).toBe(t2.key);
  });
});
