import { describe, expect, it } from "vitest";
import {
  classifyAccess,
  classifyRunnability,
  classifySurface,
  classifyTraffic,
} from "./tags";

describe("classifyAccess", () => {
  it("keeps missing access unknown", () => {
    expect(classifyAccess({ highway: "footway" })).toBe("unknown");
  });
  it("treats foot=no as a hard no", () => {
    expect(classifyAccess({ highway: "footway", foot: "no" })).toBe("no");
  });
  it("treats access=private as no", () => {
    expect(classifyAccess({ highway: "service", access: "private" })).toBe("no");
  });
  it("lets an explicit foot=yes override a generic restriction", () => {
    expect(classifyAccess({ highway: "path", access: "private", foot: "yes" })).toBe("allowed");
  });
});

describe("classifySurface", () => {
  it("is unknown when untagged (never penalised)", () => {
    expect(classifySurface({ highway: "path" })).toBe("unknown");
  });
  it("maps asphalt to paved", () => {
    expect(classifySurface({ surface: "asphalt" })).toBe("paved");
  });
  it("maps grass to loose", () => {
    expect(classifySurface({ surface: "grass" })).toBe("loose");
  });
});

describe("classifyTraffic", () => {
  it("is none for footways", () => {
    expect(classifyTraffic({ highway: "footway" })).toBe("none");
  });
  it("is high for primary roads", () => {
    expect(classifyTraffic({ highway: "primary" })).toBe("high");
  });
  it("drops a notch when a sidewalk is mapped", () => {
    expect(classifyTraffic({ highway: "primary", sidewalk: "both" })).toBe("medium");
  });
  it("is unknown for unrecognised highway values", () => {
    expect(classifyTraffic({ highway: "raceway" })).toBe("unknown");
  });
});

describe("classifyRunnability", () => {
  it("is disallowed when access is no", () => {
    expect(classifyRunnability({ highway: "footway", foot: "no" })).toBe("disallowed");
  });
  it("is good for a residential street", () => {
    expect(classifyRunnability({ highway: "residential" })).toBe("good");
  });
  it("is poor for a primary road", () => {
    expect(classifyRunnability({ highway: "primary" })).toBe("poor");
  });
});
