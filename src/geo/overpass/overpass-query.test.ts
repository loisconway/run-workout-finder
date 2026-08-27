import { describe, expect, it } from "vitest";
import { buildRunnableWaysQuery } from "./overpass-query";

const bbox = { south: 52.19, west: 0.09, north: 52.21, east: 0.11 };

describe("buildRunnableWaysQuery", () => {
  it("embeds the bbox in south,west,north,east order", () => {
    const q = buildRunnableWaysQuery(bbox, 25);
    expect(q).toContain("(52.19,0.09,52.21,0.11)");
  });

  it("sets the timeout", () => {
    expect(buildRunnableWaysQuery(bbox, 30)).toContain("[timeout:30]");
  });

  it("excludes motorways and non-physical areas", () => {
    const q = buildRunnableWaysQuery(bbox, 25);
    expect(q).toContain("motorway");
    expect(q).toContain('["area"!~"yes"]');
  });

  it("requests geometry", () => {
    expect(buildRunnableWaysQuery(bbox, 25)).toContain("out geom;");
  });
});
