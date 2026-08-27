import { describe, expect, it } from "vitest";
import { extractGreenSpaces } from "./green-space";

// ~300 m square ≈ 90,000 m² — comfortably over the min-area threshold.
const bigRing = [
  { lat: 51.5, lon: -0.1 },
  { lat: 51.5, lon: -0.0957 },
  { lat: 51.5027, lon: -0.0957 },
  { lat: 51.5027, lon: -0.1 },
  { lat: 51.5, lon: -0.1 },
];
const tinyRing = [
  { lat: 51.4, lon: -0.2 },
  { lat: 51.4, lon: -0.19995 },
  { lat: 51.40003, lon: -0.19995 },
  { lat: 51.40003, lon: -0.2 },
  { lat: 51.4, lon: -0.2 },
];

describe("extractGreenSpaces", () => {
  it("reads a park way, classifies it, and skips highway ways", () => {
    const spaces = extractGreenSpaces({
      elements: [
        { type: "way", id: 1, geometry: bigRing, tags: { leisure: "park", name: "Test Park" } },
        { type: "way", id: 2, geometry: bigRing, tags: { highway: "footway", leisure: "park" } },
      ],
    });
    expect(spaces).toHaveLength(1);
    expect(spaces[0]).toMatchObject({ id: "osm:way:1", name: "Test Park", kind: "park" });
    expect(spaces[0]!.rings[0]!.length).toBe(4); // closing point dropped
  });

  it("drops green spaces below the minimum area", () => {
    const spaces = extractGreenSpaces({
      elements: [{ type: "way", id: 3, geometry: tinyRing, tags: { landuse: "grass" } }],
    });
    expect(spaces).toHaveLength(0);
  });

  it("reconstructs a multipolygon relation from its outer members", () => {
    const spaces = extractGreenSpaces({
      elements: [
        {
          type: "relation",
          id: 9,
          tags: { type: "multipolygon", leisure: "park", name: "Big Common" },
          members: [
            { type: "way", role: "outer", geometry: bigRing },
            { type: "way", role: "inner", geometry: tinyRing },
          ],
        },
      ],
    });
    expect(spaces).toHaveLength(1);
    expect(spaces[0]!.id).toBe("osm:relation:9");
    expect(spaces[0]!.rings).toHaveLength(1); // inner ring ignored
  });

  it("records access from the feature's own tags", () => {
    const spaces = extractGreenSpaces({
      elements: [
        { type: "way", id: 20, geometry: bigRing, tags: { leisure: "park" } },
        { type: "way", id: 21, geometry: bigRing, tags: { leisure: "park", access: "private" } },
        { type: "way", id: 22, geometry: bigRing, tags: { leisure: "pitch", access: "no", foot: "yes" } },
      ],
    });
    expect(spaces.find((s) => s.id === "osm:way:20")!.access).toBe("unknown");
    expect(spaces.find((s) => s.id === "osm:way:21")!.access).toBe("restricted");
    // leisure=pitch isn't a green-space kind we keep, so id 22 is absent.
    expect(spaces.some((s) => s.id === "osm:way:22")).toBe(false);
  });

  it("classifies by tag", () => {
    const kinds = extractGreenSpaces({
      elements: [
        { type: "way", id: 10, geometry: bigRing, tags: { landuse: "cemetery" } },
        { type: "way", id: 11, geometry: bigRing, tags: { natural: "wood" } },
        { type: "way", id: 12, geometry: bigRing, tags: { leisure: "recreation_ground" } },
      ],
    }).map((s) => s.kind);
    expect(kinds).toEqual(["cemetery", "woodland", "recreation_ground"]);
  });
});
