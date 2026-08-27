import { describe, expect, it } from "vitest";
import { buildNetworkQuery } from "./overpass-query";

const bbox = { south: 52.19, west: 0.09, north: 52.21, east: 0.11 };

describe("buildNetworkQuery", () => {
  it("embeds the bbox in south,west,north,east order", () => {
    const q = buildNetworkQuery(bbox, 25);
    expect(q).toContain("(52.19,0.09,52.21,0.11)");
  });

  it("sets the timeout", () => {
    expect(buildNetworkQuery(bbox, 30)).toContain("[timeout:30]");
  });

  it("excludes motorways and non-physical areas", () => {
    const q = buildNetworkQuery(bbox, 25);
    expect(q).toContain("motorway");
    expect(q).toContain('["area"!~"yes"]');
  });

  it("also asks for green space ways and relations", () => {
    const q = buildNetworkQuery(bbox, 25);
    expect(q).toContain('way["leisure"~');
    expect(q).toContain('relation["landuse"~');
    expect(q).toContain("park");
    expect(q).toContain("cemetery");
  });

  it("requests geometry", () => {
    expect(buildNetworkQuery(bbox, 25)).toContain("out geom;");
  });
});
