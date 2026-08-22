import { describe, expect, it } from "vitest";
import { semanticZoomFromBarSpacing } from "./semantic-zoom";

describe("semanticZoomFromBarSpacing", () => {
  it("maps sparse, normal and dense chart views to the intended presentation density", () => {
    expect(semanticZoomFromBarSpacing(3.9)).toBe("FAR");
    expect(semanticZoomFromBarSpacing(4)).toBe("NORMAL");
    expect(semanticZoomFromBarSpacing(11)).toBe("NORMAL");
    expect(semanticZoomFromBarSpacing(11.1)).toBe("NEAR");
  });
});
