import { describe, expect, it } from "vitest";
import {
  buildStrategyHistoricalPlan,
  requiredStrategyHistoryTimeframes,
  STRATEGY_TESTER_MAX_SERIES_BARS,
  strategyTesterTimeframeSupported,
} from "./strategyHistoricalLoader";

describe("Strategy Tester historical loader planning", () => {
  it("loads primary, lower, higher and Daily without duplicate requests", () => {
    expect(requiredStrategyHistoryTimeframes("4H")).toEqual(["4H", "1H", "1D"]);
    expect(requiredStrategyHistoryTimeframes("1D")).toEqual(["1D", "4H", "1W"]);
  });

  it("rejects edge timeframes whose MTF policy cannot provide independent roles", () => {
    expect(strategyTesterTimeframeSupported("1M")).toBe(false);
    expect(strategyTesterTimeframeSupported("1W")).toBe(false);
    expect(strategyTesterTimeframeSupported("1H")).toBe(true);
    expect(() => requiredStrategyHistoryTimeframes("1M")).toThrow(/lower\/higher role/);
  });

  it("keeps a maximum-depth 1D replay inside the bounded per-series budget", () => {
    const endTime = Date.UTC(2026, 7, 24, 0, 0, 0);
    const plan = buildStrategyHistoricalPlan({
      primaryTimeframe: "1D",
      depthBars: 500,
      warmupBars: 400,
      endTime,
    });

    expect(plan.loadStartTime).toBeLessThan(endTime);
    expect(plan.estimatedBarsByTimeframe["4H"]).toBeLessThanOrEqual(STRATEGY_TESTER_MAX_SERIES_BARS);
    expect(plan.estimatedBarsByTimeframe["1W"]).toBeGreaterThan(52);
  });

  it("fails before network I/O when the user requests an unsafe history depth", () => {
    expect(() => buildStrategyHistoricalPlan({
      primaryTimeframe: "1H",
      depthBars: 501,
      endTime: Date.UTC(2026, 7, 24, 0, 0, 0),
    })).toThrow(/30 đến 500/);
  });
});
