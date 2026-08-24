import { describe, expect, it } from "vitest";
import type { StrategyTesterResult } from "@/features/strategy/strategyTester";
import type { WalkForwardResult } from "./walk-forward";
import {
  summarizeGroupBacktestResults,
  summarizeGroupStrategyResults,
} from "./group-strategy-tester";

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

function backtestResult(
  symbol: string,
  timeframe: string,
  options: {
    strategyConfigHash?: string;
    entryScriptHash?: string;
    exitScriptHash?: string;
    direction?: "LONG" | "SHORT";
    totalTrades?: number;
    wins?: number;
    netReturn?: number;
    maxDrawdown?: number;
    evaluatedCutoffs?: number;
    skipped?: number;
    endingEquity?: number;
  } = {},
): StrategyTesterResult {
  const totalTrades = options.totalTrades ?? 10;
  const wins = options.wins ?? Math.min(totalTrades, 6);
  const losses = Math.max(0, totalTrades - wins);
  return {
    testerId: `tester-${symbol}-${timeframe}-${options.strategyConfigHash ?? "config-a"}`,
    strategyConfigHash: options.strategyConfigHash ?? "config-a",
    symbol,
    timeframe,
    direction: options.direction ?? "LONG",
    entryScriptHash: options.entryScriptHash ?? "entry-a",
    exitScriptHash: options.exitScriptHash ?? "exit-a",
    dataHash: `data-${symbol}-${timeframe}`,
    trades: Array.from({ length: totalTrades }, (_, index) => ({
      direction: options.direction ?? "LONG",
      signalCutoff: 100 + index * 10,
      entryTime: 101 + index * 10,
      entryPrice: 100,
      exitTime: 105 + index * 10,
      exitPrice: index < wins ? 101 : 99,
      exitReason: "MAX_BARS" as const,
      barsHeld: 1,
      grossReturn: index < wins ? 0.01 : -0.01,
      netReturn: index < wins ? 0.01 : -0.01,
      pnl: index < wins ? 100 : -100,
      entryEvaluationId: `entry-eval-${index}`,
    })),
    totalTrades,
    wins,
    losses,
    winRate: totalTrades > 0 ? wins / totalTrades : 0,
    grossReturn: options.netReturn ?? 0.05,
    netReturn: options.netReturn ?? 0.05,
    endingEquity: options.endingEquity ?? 10_500,
    maxDrawdown: options.maxDrawdown ?? 0.08,
    evaluatedCutoffs: options.evaluatedCutoffs ?? 100,
    skippedEntrySignalsWithoutNextBar: options.skipped ?? 0,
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

describe("summarizeGroupBacktestResults", () => {
  it("ranks comparable Strategy Tester members by evidence before headline return", () => {
    const btc = backtestResult("BTCUSDT", "4H", {
      totalTrades: 20,
      wins: 11,
      netReturn: 0.06,
      evaluatedCutoffs: 180,
      maxDrawdown: 0.08,
    });
    const eth = backtestResult("ETHUSDT", "4H", {
      totalTrades: 28,
      wins: 15,
      netReturn: 0.04,
      evaluatedCutoffs: 190,
      maxDrawdown: 0.07,
    });
    const doge = backtestResult("DOGEUSDT", "4H", {
      totalTrades: 3,
      wins: 3,
      netReturn: 0.35,
      evaluatedCutoffs: 190,
      maxDrawdown: 0.01,
    });

    const summary = summarizeGroupBacktestResults([
      { symbol: "DOGEUSDT", timeframe: "4H", result: doge },
      { symbol: "BTCUSDT", timeframe: "4H", result: btc },
      { symbol: "ETHUSDT", timeframe: "4H", result: eth },
    ]);

    expect(summary.combinations.map((row) => row.symbol)).toEqual(["ETHUSDT", "BTCUSDT", "DOGEUSDT"]);
    expect(summary.combinations.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(summary.strategyConfigHash).toBe("config-a");
    expect(summary.direction).toBe("LONG");
  });

  it("summarizes variance without pooling member candles or inventing trades", () => {
    const summary = summarizeGroupBacktestResults([
      {
        symbol: "BTCUSDT",
        timeframe: "4H",
        result: backtestResult("BTCUSDT", "4H", {
          totalTrades: 10,
          wins: 6,
          netReturn: 0.10,
          maxDrawdown: 0.08,
          evaluatedCutoffs: 120,
          skipped: 1,
        }),
      },
      {
        symbol: "ETHUSDT",
        timeframe: "4H",
        result: backtestResult("ETHUSDT", "4H", {
          totalTrades: 5,
          wins: 2,
          netReturn: -0.04,
          maxDrawdown: 0.14,
          evaluatedCutoffs: 100,
          skipped: 2,
        }),
      },
      {
        symbol: "BNBUSDT",
        timeframe: "4H",
        result: backtestResult("BNBUSDT", "4H", {
          totalTrades: 0,
          wins: 0,
          netReturn: 0,
          maxDrawdown: 0,
          evaluatedCutoffs: 90,
        }),
      },
    ]);

    expect(summary.combinationCount).toBe(3);
    expect(summary.totalTrades).toBe(15);
    expect(summary.totalWins).toBe(8);
    expect(summary.totalLosses).toBe(7);
    expect(summary.weightedWinRate).toBeCloseTo(8 / 15);
    expect(summary.profitableCombinationCount).toBe(1);
    expect(summary.zeroTradeCombinationCount).toBe(1);
    expect(summary.totalEvaluatedCutoffs).toBe(310);
    expect(summary.totalSkippedEntrySignalsWithoutNextBar).toBe(3);
    expect(summary.medianWinRate).toBeCloseTo(0.5);
    expect(summary.winRateSpread).toBeCloseTo(0.2);
    expect(summary.meanNetReturn).toBeCloseTo(0.02);
    expect(summary.medianNetReturn).toBeCloseTo(0);
    expect(summary.netReturnSpread).toBeCloseTo(0.14);
    expect(summary.meanMaxDrawdown).toBeCloseTo((0.08 + 0.14) / 3);
    expect(summary.worstMaxDrawdown).toBeCloseTo(0.14);
  });

  it("rejects duplicate symbol/timeframe members", () => {
    const btc = backtestResult("BTCUSDT", "4H");
    expect(() => summarizeGroupBacktestResults([
      { symbol: "BTCUSDT", timeframe: "4H", result: btc },
      { symbol: "BTCUSDT", timeframe: "4H", result: btc },
    ])).toThrow(/Duplicate group backtest/);
  });

  it("rejects the same scripts when execution config differs", () => {
    const btc = backtestResult("BTCUSDT", "4H", { strategyConfigHash: "fees-004" });
    const eth = backtestResult("ETHUSDT", "4H", { strategyConfigHash: "fees-005" });

    expect(() => summarizeGroupBacktestResults([
      { symbol: "BTCUSDT", timeframe: "4H", result: btc },
      { symbol: "ETHUSDT", timeframe: "4H", result: eth },
    ])).toThrow(/different Strategy Tester execution configs/);
  });

  it("rejects direction or script mismatches even if a caller forges the same config hash", () => {
    const btc = backtestResult("BTCUSDT", "4H");
    const shortEth = backtestResult("ETHUSDT", "4H", { direction: "SHORT" });
    expect(() => summarizeGroupBacktestResults([
      { symbol: "BTCUSDT", timeframe: "4H", result: btc },
      { symbol: "ETHUSDT", timeframe: "4H", result: shortEth },
    ])).toThrow(/different directions/);

    const otherScript = backtestResult("ETHUSDT", "4H", { entryScriptHash: "entry-b" });
    expect(() => summarizeGroupBacktestResults([
      { symbol: "BTCUSDT", timeframe: "4H", result: btc },
      { symbol: "ETHUSDT", timeframe: "4H", result: otherScript },
    ])).toThrow(/different strategy scripts/);
  });

  it("rejects Strategy Tester provenance that does not match requested identity", () => {
    expect(() => summarizeGroupBacktestResults([
      { symbol: "BTCUSDT", timeframe: "4H", result: backtestResult("ETHUSDT", "4H") },
    ])).toThrow(/provenance/);
  });
});