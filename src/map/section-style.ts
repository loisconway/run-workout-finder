import type { SessionSectionKind } from "@/core";

/**
 * The colour and label for each `SessionSection` kind. Shared by the map
 * (`MapLibreMapController.renderSession`) and the text summary so a session
 * reads the same way in both. Mirrors the dev viewer palette in
 * `scripts/run-session-plan.ts`.
 */
export const SECTION_COLOUR: Record<SessionSectionKind, string> = {
  warmup: "#2563eb",
  work: "#dc2626",
  recovery: "#f59e0b",
  cooldown: "#059669",
};

export const SECTION_LABEL: Record<SessionSectionKind, string> = {
  warmup: "Warm-up",
  work: "Work",
  recovery: "Recovery",
  cooldown: "Cool-down",
};

export const SECTION_KINDS = Object.keys(SECTION_COLOUR) as SessionSectionKind[];
