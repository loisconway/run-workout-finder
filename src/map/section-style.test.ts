import { describe, expect, it } from "vitest";
import type { SessionSectionKind } from "@/core";
import { SECTION_COLOUR, SECTION_KINDS, SECTION_LABEL } from "./section-style";

const ALL_KINDS: SessionSectionKind[] = ["warmup", "work", "recovery", "cooldown"];

describe("section-style", () => {
  it("has a colour and a label for every section kind", () => {
    for (const kind of ALL_KINDS) {
      expect(SECTION_COLOUR[kind]).toMatch(/^#[0-9a-f]{6}$/i);
      expect(SECTION_LABEL[kind].length).toBeGreaterThan(0);
    }
  });

  it("SECTION_KINDS lists them all", () => {
    expect([...SECTION_KINDS].sort()).toEqual([...ALL_KINDS].sort());
  });
});
