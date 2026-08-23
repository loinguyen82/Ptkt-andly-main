import { describe, expect, it } from "vitest";
import type { WalkForwardResult } from "./walk-forward";
import { summarizeGroupStrategyResults } from "./group-strategy-tester";

function result(
  symbol: string,
  timeframe: string,
  sampleCount: number,
  observedHitRate: number,
  reliabilityError: number,
  gateAllowed: boolean,
): WalkForwardResult {
  return {
    report: {
      version: "1",
      segment: { symbol, timeframe, regime: "TEST", engineVersion: "test" },
      sampleCount,
      reliabilityError,
      confidenceIntervalWidth: 0.1,
      meanPredictedProbability: observedHitRate,
      observedHitRate,
      brierScore: 0.2,
      walkForward: {
        protocol: "ROLLING_ORIGIN_OOS_V1",
        trainBars: 20,
        testBars: 10,
        stepBars: 10,
        windowCount: sampleCount,
        evaluatedWindowCount: sampleCount,
        skippedWindowCount: 0,
        resolvedCount: sampleCount,
        ambiguousCount: 0,
        unresolvedCount: 0,
        provenanceVerifiedCount: sampleCount,
        provenanceUnverifiedCount: 0,
        lookaheadRejectedCount: 0,
        winRate: observedHitRate,
        generatedAt: 1,
      },
    },
    gate: gateAllowed ? { allowed: true } : { allowed: false, reason: "Thiếu mẫu calibration" },
    windows: [],
    evaluations: [],
  };
}

describe("summarizeGroupStrategyResults", () => {
  it("ranks evidence-qualified members before small-sample headline win rates", () => {
    const summary = summarizeGroupStrategyResults([
      { symbol: "DOGE/USDT", timeframe: "4H", result: result("DOGE/USDT", "4H", 10, 0.9, 0.04, false) },
      { symbol: "BTC/USDT", timeframe: "4H", result: result("BTC/USDT", "4H", 120, 0.6, 0.05, true) },
      { symbol: "ETH/USDT", timeframe: "4H", result: result("ETH/USDT", "4H", 140, 0.55, 0.04, true) },
    ]);

    expect(summary.combinations.map((row) => row.symbol)).toEqual(["ETH/USDT", "BTC/USDT", "DOGE/USDT"]);
    expect(summary.combinations.map((row) => row.rank)).toEqual([1, 2, 3]);
  });

  it("aggregates group metrics without pooling or inventing member samples", () => {
    const summary = summarizeGroupStrategyResults([
      { symbol: "BTC/USDT", timeframe: "4H", result: result("BTC/USDT", "4H", 100, 0.6, 0.05, true) },
      { symbol: "ETH/USDT", timeframe: "4H", result: result("ETH/USDT", "4H", 50, 0.4, 0.1, false) },
    ]);

    expect(summary.totalSamples).toBe(150);
    expect(summary.totalResolved).toBe(150);
    expect(summary.gateAllowedCount).toBe(1);
    expect(summary.weightedObservedHitRate).toBeCloseTo((100 * 0.6 + 50 * 0.4) / 150);
    expect(summary.medianObservedHitRate).toBeCloseTo(0.5);
    expect(summary.hitRateSpread).toBeCloseTo(0.2);
    expect(summary.meanReliabilityError).toBeCloseTo(0.075);
  });

  it("rejects duplicate symbol/timeframe combinations", () => {
    const btc = result("BTC/USDT", "4H", 10, 0.5, 0.1, false);
    expect(() => summarizeGroupStrategyResults([
      { symbol: "BTC/USDT", timeframe: "4H", result: btc },
      { symbol: "BTC/USDT", timeframe: "4H", result: btc },
    ])).toThrow(/Duplicate/);
  });

  it("rejects report provenance that does not match the requested combination", () => {
    expect(() => summarizeGroupStrategyResults([
      { symbol: "BTC/USDT", timeframe: "4H", result: result("ETH/USDT", "4H", 10, 0.5, 0.1, false) },
    ])).toThrow(/provenance/);
  });
});
