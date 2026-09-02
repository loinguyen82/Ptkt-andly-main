import { describe, expect, it } from "vitest";
import { defaultStructuralProfile } from "@/auto-fib/profiles";
import { automatedAnalysisDistance } from "./automated-analysis-type";

describe("automated analysis sensitivity profile", () => {
  it("keeps Enhanced more sensitive than Standard and Original", () => {
    expect(automatedAnalysisDistance("enhanced", "4H")).toBe(3);
    expect(automatedAnalysisDistance("standard", "4H")).toBe(6);
    expect(automatedAnalysisDistance("original", "4H")).toBe(12);
  });

  it("preserves the existing 1H Auto Fib profile", () => {
    expect(automatedAnalysisDistance("enhanced", "1H")).toBe(5);
    expect(automatedAnalysisDistance("standard", "1H")).toBe(8);
    expect(automatedAnalysisDistance("original", "1H")).toBe(13);
    expect(defaultStructuralProfile("standard", "1H").candleDistance).toBe(8);
  });
});
