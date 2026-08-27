import { describe, expect, it } from "vitest";
import { greenSpaceDesirability } from "./green";

describe("greenSpaceDesirability", () => {
  it("prefers parks / rec grounds / commons", () => {
    expect(greenSpaceDesirability("park")).toBe("preferred");
    expect(greenSpaceDesirability("recreation_ground")).toBe("preferred");
    expect(greenSpaceDesirability("common")).toBe("preferred");
  });

  it("is neutral on woodland / grassland / nature reserve", () => {
    expect(greenSpaceDesirability("woodland")).toBe("neutral");
    expect(greenSpaceDesirability("grassland")).toBe("neutral");
    expect(greenSpaceDesirability("nature_reserve")).toBe("neutral");
  });

  it("discourages (but does not reject) cemeteries", () => {
    expect(greenSpaceDesirability("cemetery")).toBe("discouraged");
  });
});
