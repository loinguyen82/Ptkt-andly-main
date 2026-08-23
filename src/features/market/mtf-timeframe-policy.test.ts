import { describe, expect, it } from "vitest";
import { timeframes, type Timeframe } from "@/data/tradingData";
import { resolveMtfTimeframes } from "./mtf-timeframe-policy";

const rank = (timeframe: Timeframe) => timeframes.indexOf(timeframe);

describe("MTF timeframe policy", () => {
  it("uses a genuinely lower timing frame and higher regime frame for interior timeframes", () => {
    for (const primary of timeframes.slice(1, -1)) {
      const roles = resolveMtfTimeframes(primary);
      expect(roles.primary).toBe(primary);
      expect(rank(roles.lower)).toBeLessThan(rank(primary));
      expect(rank(roles.higher)).toBeGreaterThan(rank(primary));
    }
  });

  it("fails closed at the 1M boundary where no lower timeframe exists", () => {
    expect(resolveMtfTimeframes("1M")).toEqual({ lower: "1M", primary: "1M", higher: "5M" });
  });

  it("fails closed at the 1W boundary where no higher timeframe exists", () => {
    expect(resolveMtfTimeframes("1W")).toEqual({ lower: "1D", primary: "1W", higher: "1W" });
  });

  it("keeps 4H on a practical 1H / 4H / 1D stack", () => {
    expect(resolveMtfTimeframes("4H")).toEqual({ lower: "1H", primary: "4H", higher: "1D" });
  });
});
