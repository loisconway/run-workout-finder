import { describe, expect, it } from "vitest";
import {
  bboxAround,
  bboxCenter,
  bboxCovers,
  bearingDegrees,
  bearingDeltaDegrees,
  haversineMeters,
  isClosedPath,
  pathLengthMeters,
  pointInRing,
  ringAreaSqM,
} from "./geo";

describe("haversineMeters", () => {
  it("is ~0 for identical points", () => {
    expect(haversineMeters({ lat: 52.2, lng: 0.1 }, { lat: 52.2, lng: 0.1 })).toBe(0);
  });

  it("matches a known distance within 0.5%", () => {
    // Cambridge to London, ~79 km.
    const d = haversineMeters({ lat: 52.2053, lng: 0.1218 }, { lat: 51.5074, lng: -0.1278 });
    expect(d).toBeGreaterThan(78_000);
    expect(d).toBeLessThan(80_000);
  });
});

describe("bearingDegrees", () => {
  it("points east", () => {
    expect(bearingDegrees({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 0);
  });
  it("points north", () => {
    expect(bearingDegrees({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(0, 0);
  });
});

describe("bearingDeltaDegrees", () => {
  it("wraps around 360", () => {
    expect(bearingDeltaDegrees(350, 10)).toBeCloseTo(20, 5);
    expect(bearingDeltaDegrees(10, 350)).toBeCloseTo(20, 5);
  });
  it("caps at 180", () => {
    expect(bearingDeltaDegrees(0, 270)).toBeCloseTo(90, 5);
  });
});

describe("pathLengthMeters / isClosedPath", () => {
  const square = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.001 },
    { lat: 0.001, lng: 0.001 },
    { lat: 0.001, lng: 0 },
    { lat: 0, lng: 0 },
  ];
  it("sums segment lengths", () => {
    expect(pathLengthMeters(square)).toBeGreaterThan(400);
  });
  it("detects a closed loop", () => {
    expect(isClosedPath(square)).toBe(true);
    expect(isClosedPath(square.slice(0, 3))).toBe(false);
  });
});

describe("bbox helpers", () => {
  it("bboxAround is centred and roughly square", () => {
    const c = { lat: 52.2, lng: 0.1 };
    const box = bboxAround(c, 1000);
    expect(bboxCenter(box).lat).toBeCloseTo(c.lat, 6);
    expect(bboxCenter(box).lng).toBeCloseTo(c.lng, 6);
    const latSpanM = (box.north - box.south) * 111_320;
    expect(latSpanM).toBeGreaterThan(1900);
    expect(latSpanM).toBeLessThan(2100);
  });

  it("bboxCovers is true only for fully-contained boxes", () => {
    const outer = bboxAround({ lat: 52.2, lng: 0.1 }, 2000);
    const inner = bboxAround({ lat: 52.2, lng: 0.1 }, 500);
    expect(bboxCovers(outer, inner)).toBe(true);
    expect(bboxCovers(inner, outer)).toBe(false);
  });
});

describe("pointInRing", () => {
  const square = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 1 },
    { lat: 1, lng: 1 },
    { lat: 1, lng: 0 },
  ];
  it("is true inside, false outside", () => {
    expect(pointInRing({ lat: 0.5, lng: 0.5 }, square)).toBe(true);
    expect(pointInRing({ lat: 1.5, lng: 0.5 }, square)).toBe(false);
    expect(pointInRing({ lat: 0.5, lng: -0.1 }, square)).toBe(false);
  });
});

describe("ringAreaSqM", () => {
  it("approximates a small rectangle's area", () => {
    // ~200 m (N-S) x ~200 m (E-W) near London.
    const d = 200 / 111_132;
    const ring = [
      { lat: 51.5, lng: -0.1 },
      { lat: 51.5, lng: -0.1 + 200 / (111_320 * Math.cos((51.5 * Math.PI) / 180)) },
      { lat: 51.5 + d, lng: -0.1 + 200 / (111_320 * Math.cos((51.5 * Math.PI) / 180)) },
      { lat: 51.5 + d, lng: -0.1 },
    ];
    expect(ringAreaSqM(ring)).toBeGreaterThan(38_000);
    expect(ringAreaSqM(ring)).toBeLessThan(42_000);
  });
});
