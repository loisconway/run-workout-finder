import { describe, expect, it } from "vitest";
import type { ElevationGrid } from "@/core";
import { profileFromGrid, sampleElevationGrid } from "./grid";

// 3×3 grid over a 1°×1° box: elevation rises linearly west→east 0…20 m.
const grid: ElevationGrid = {
  bbox: { south: 0, west: 0, north: 1, east: 1 },
  rows: 3,
  cols: 3,
  spacingMeters: 100,
  elevations: [0, 10, 20, 0, 10, 20, 0, 10, 20],
  source: "test",
};

describe("sampleElevationGrid", () => {
  it("bilinearly interpolates between cells", () => {
    const [a, b, c] = sampleElevationGrid(
      [
        { lat: 0.5, lng: 0 }, // west edge → 0
        { lat: 0.5, lng: 0.5 }, // middle → 10
        { lat: 0.5, lng: 0.25 }, // quarter → 5
      ],
      grid,
    );
    expect(a).toBeCloseTo(0, 5);
    expect(b).toBeCloseTo(10, 5);
    expect(c).toBeCloseTo(5, 5);
  });

  it("clamps points outside the grid to the edge", () => {
    expect(sampleElevationGrid([{ lat: 0.5, lng: 2 }], grid)[0]).toBeCloseTo(20, 5);
  });

  it("returns null for an all-null grid", () => {
    const empty: ElevationGrid = { ...grid, elevations: grid.elevations.map(() => null) };
    expect(sampleElevationGrid([{ lat: 0.5, lng: 0.5 }], empty)[0]).toBeNull();
  });
});

describe("profileFromGrid", () => {
  it("never reports better than 'sparse' and widens the uncertainty band", () => {
    const path = [
      { lat: 0.5, lng: 0 },
      { lat: 0.5, lng: 0.5 },
      { lat: 0.5, lng: 1 },
    ];
    const profile = profileFromGrid(path, grid);
    expect(profile.quality).toBe("sparse");
    expect(profile.gradient.uncertaintyPercent).toBeGreaterThanOrEqual(3);
    // Rises west→east (smoothing shifts the exact endpoints).
    expect(profile.elevationsMeters[0]!).toBeLessThan(profile.elevationsMeters[2]!);
    expect(profile.gainMeters).toBeGreaterThanOrEqual(8);
  });
});
