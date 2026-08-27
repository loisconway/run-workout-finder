import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normaliseOverpass } from "./normalise";
import { isOk } from "@/core";

const fixture = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../test/fixtures/overpass-sample.json", import.meta.url)),
    "utf8",
  ),
) as unknown;

const bbox = { south: 52.198, west: 0.098, north: 52.203, east: 0.104 };

describe("normaliseOverpass", () => {
  it("returns a malformed error for a non-Overpass payload", () => {
    const r = normaliseOverpass({ nope: true }, bbox, "test");
    expect(r.ok).toBe(false);
  });

  it("builds a network, dropping foot=no ways", () => {
    const r = normaliseOverpass(fixture, bbox, "test");
    expect(isOk(r)).toBe(true);
    if (!isOk(r)) return;
    const net = r.value;

    // way 1003 has foot=no and must be excluded.
    expect(net.edges.some((e) => e.id.startsWith("osm:way:1003"))).toBe(false);

    // way 1001 (footway, 3 nodes) is split at the shared node 2 into 2 edges.
    const way1001 = net.edges.filter((e) => e.id.startsWith("osm:way:1001"));
    expect(way1001.length).toBe(2);
    expect(way1001[0]!.surface).toBe("paved");
    expect(way1001[0]!.name).toBe("Riverside Path");
  });

  it("shares the junction node between the two ways", () => {
    const r = normaliseOverpass(fixture, bbox, "test");
    if (!isOk(r)) throw new Error("expected ok");
    const ids = new Set(r.value.nodes.map((n) => n.id));
    expect(ids.has("osm:node:2")).toBe(true);
    // node 2 is referenced by edges from both ways
    const touching = r.value.edges.filter(
      (e) => e.fromNodeId === "osm:node:2" || e.toNodeId === "osm:node:2",
    );
    const sourceWays = new Set(touching.map((e) => e.id.split(":")[2]));
    expect(sourceWays.size).toBeGreaterThanOrEqual(2);
  });

  it("extracts green spaces and tags edges that fall inside one", () => {
    const r = normaliseOverpass(fixture, bbox, "test");
    if (!isOk(r)) throw new Error("expected ok");
    const net = r.value;

    expect(net.greenSpaces.map((g) => g.name)).toContain("Mill Lane Park");

    // way 1002 (Mill Lane) runs through the park; way 1001 does not.
    const millLane = net.edges.find((e) => e.id.startsWith("osm:way:1002"));
    const riverside = net.edges.filter((e) => e.id.startsWith("osm:way:1001"));
    expect(millLane!.greenSpaceId).toBe("osm:way:2001");
    expect(riverside.every((e) => e.greenSpaceId === undefined)).toBe(true);

    // The park polygon is not itself a runnable edge.
    expect(net.edges.some((e) => e.id.startsWith("osm:way:2001"))).toBe(false);
  });

  it("excludes a private green space and the paths inside it", () => {
    const withPrivate = {
      elements: [
        {
          type: "way",
          id: 3001,
          nodes: [30, 31],
          geometry: [
            { lat: 52.2011, lon: 0.102 },
            { lat: 52.2011, lon: 0.103 },
          ],
          tags: { highway: "footway" },
        },
        {
          type: "way",
          id: 3002,
          nodes: [40, 41, 42, 43, 40],
          geometry: [
            { lat: 52.2005, lon: 0.1015 },
            { lat: 52.2005, lon: 0.104 },
            { lat: 52.2018, lon: 0.104 },
            { lat: 52.2018, lon: 0.1015 },
            { lat: 52.2005, lon: 0.1015 },
          ],
          tags: { leisure: "park", name: "Private Grounds", access: "private" },
        },
      ],
    };
    const r = normaliseOverpass(withPrivate, bbox, "test");
    if (!isOk(r)) throw new Error("expected ok");
    expect(r.value.greenSpaces.some((g) => g.name === "Private Grounds")).toBe(false);
    // The footway sits inside the private polygon and has no own foot=yes.
    expect(r.value.edges.some((e) => e.id.startsWith("osm:way:3001"))).toBe(false);
  });

  it("always carries OSM attribution", () => {
    const r = normaliseOverpass(fixture, bbox, "test");
    if (!isOk(r)) throw new Error("expected ok");
    expect(r.value.attribution).toContain("OpenStreetMap");
  });
});
