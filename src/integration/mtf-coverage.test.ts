import { describe, expect, it } from "vitest";
import { buildSnapshot } from "@/core/fingerprint";
import { resolveMtfCoverage } from "./mtf-coverage";

const engineSnapshot = (cutoff: number) => buildSnapshot({ engineId: "STRUCTURE_HIERARCHY", engineVersion: "1", candles: [], asOfCloseTime: cutoff, config: {}, payload: { direction: "BULLISH" } });

describe("resolveMtfCoverage", () => {
  it("treats a duplicate boundary timeframe as a missing role instead of false MTF confirmation", () => {
    const snapshot = engineSnapshot(10);
    const result = resolveMtfCoverage([
      { timeframe: "15M", role: "LOWER_TIMING", snapshot },
      { timeframe: "15M", role: "PRIMARY_THESIS", snapshot },
      { timeframe: "1D", role: "HIGHER_REGIME", snapshot },
    ], "15M");

    expect(result.lowerSnapshot).toBeNull();
    expect(result.primarySnapshot).toBe(snapshot);
    expect(result.coverage).toMatchObject({ label: "KHÁ ĐẦY ĐỦ", availableTimeframes: ["15M", "1D"], mtfContext: { lowerTiming: "MISSING", higherRegime: "AVAILABLE" } });
    expect(result.coverage.missingTimeframes).toContain("khung thấp hơn 15M");
  });

  it("marks coverage missing when the primary thesis is unavailable", () => {
    const snapshot = engineSnapshot(10);
    const result = resolveMtfCoverage([
      { timeframe: "15M", role: "LOWER_TIMING", snapshot },
      { timeframe: "4H", role: "PRIMARY_THESIS", snapshot: null },
      { timeframe: "1D", role: "HIGHER_REGIME", snapshot },
    ], "4H");
    expect(result.coverage.label).toBe("THIẾU DỮ LIỆU");
    expect(result.coverage.missingTimeframes).toContain("4H");
  });
});
