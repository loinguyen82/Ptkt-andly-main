import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import { analyzeDerivativesContext } from "./derivatives-context";

function candle(index: number, close: number): Candle {
  return {
    openTime: index * 1_000,
    closeTime: index * 1_000 + 999,
    open: close - 1,
    high: close + 1,
    low: close - 2,
    close,
    volume: 100,
    closed: true,
  };
}

function context(candles: Candle[], asOfCloseTime: number): AnalysisContext {
  return {
    symbol: "BTCUSDT",
    timeframe: "15m",
    timeframeRole: "PRIMARY_THESIS",
    candles,
    asOfCloseTime,
    tickSize: 0.1,
  };
}

describe("derivatives context engine", () => {
  it("classifies price-up plus rising OI as long buildup", () => {
    const candles = [candle(1, 100), candle(2, 102)];
    const snapshot = analyzeDerivativesContext(context(candles, candles[1].closeTime), {
      openInterest: [
        { apiSymbol: "BTCUSDT", sumOpenInterest: 100, sumOpenInterestValue: 10_000, timestamp: candles[0].closeTime },
        { apiSymbol: "BTCUSDT", sumOpenInterest: 110, sumOpenInterestValue: 11_220, timestamp: candles[1].closeTime },
      ],
      taker: [
        { apiSymbol: "BTCUSDT", buySellRatio: 1.5, buyVolume: 150, sellVolume: 100, timestamp: candles[1].closeTime },
      ],
    });

    expect(snapshot.payload).toMatchObject({
      state: "LONG_BUILDUP",
      alignment: "BULLISH",
      openInterestDelta: 10,
      openInterestDeltaPct: 0.1,
      takerImbalance: 0.2,
    });
  });

  it("does not consume derivatives observations after the analysis cutoff", () => {
    const candles = [candle(1, 100), candle(2, 98)];
    const cutoff = candles[1].closeTime;
    const snapshot = analyzeDerivativesContext(context(candles, cutoff), {
      openInterest: [
        { apiSymbol: "BTCUSDT", sumOpenInterest: 100, sumOpenInterestValue: 10_000, timestamp: candles[0].closeTime },
        { apiSymbol: "BTCUSDT", sumOpenInterest: 110, sumOpenInterestValue: 10_780, timestamp: cutoff },
        { apiSymbol: "BTCUSDT", sumOpenInterest: 80, sumOpenInterestValue: 7_840, timestamp: cutoff + 1 },
      ],
      taker: [
        { apiSymbol: "BTCUSDT", buySellRatio: 0.5, buyVolume: 50, sellVolume: 100, timestamp: cutoff },
        { apiSymbol: "BTCUSDT", buySellRatio: 2, buyVolume: 200, sellVolume: 100, timestamp: cutoff + 1 },
      ],
    });

    expect(snapshot.payload?.state).toBe("SHORT_BUILDUP");
    expect(snapshot.payload?.alignment).toBe("BEARISH");
    expect(snapshot.payload?.openInterestDelta).toBe(10);
  });

  it("reports unavailable instead of fabricating neutral OI evidence", () => {
    const candles = [candle(1, 100), candle(2, 101)];
    const snapshot = analyzeDerivativesContext(context(candles, candles[1].closeTime), {});
    expect(snapshot.payload).toMatchObject({
      state: "UNAVAILABLE",
      alignment: "UNAVAILABLE",
      openInterestDelta: null,
    });
    expect(snapshot.payload?.coverage.complete).toBe(false);
  });

  it("captures funding percentile, positioning divergence and basis when available", () => {
    const candles = [candle(1, 100), candle(2, 101)];
    const cutoff = candles[1].closeTime;
    const snapshot = analyzeDerivativesContext(context(candles, cutoff), {
      openInterest: [
        { apiSymbol: "BTCUSDT", sumOpenInterest: 100, sumOpenInterestValue: 10_000, timestamp: candles[0].closeTime },
        { apiSymbol: "BTCUSDT", sumOpenInterest: 105, sumOpenInterestValue: 10_605, timestamp: cutoff },
      ],
      funding: [
        { apiSymbol: "BTCUSDT", fundingRate: -0.0001, fundingTime: candles[0].closeTime },
        { apiSymbol: "BTCUSDT", fundingRate: 0.0002, fundingTime: cutoff },
      ],
      globalLongShort: [
        { apiSymbol: "BTCUSDT", longAccount: 0.55, shortAccount: 0.45, longShortRatio: 1.22, timestamp: cutoff },
      ],
      topTraderPosition: [
        { apiSymbol: "BTCUSDT", longAccount: 0.6, shortAccount: 0.4, longShortRatio: 1.5, timestamp: cutoff },
      ],
      premium: {
        apiSymbol: "BTCUSDT",
        markPrice: 101,
        indexPrice: 100,
        lastFundingRate: 0.0002,
        nextFundingTime: cutoff + 10_000,
        timestamp: cutoff,
      },
    });

    expect(snapshot.payload?.fundingPercentile).toBe(1);
    expect(snapshot.payload?.topTraderPositionDivergence).toBeCloseTo(0.28);
    expect(snapshot.payload?.basisPercent).toBeCloseTo(0.01);
  });
});
