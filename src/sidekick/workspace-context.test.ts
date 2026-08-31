import { describe, expect, it } from "vitest";
import { normalizeSidekickWorkspaceContext } from "./workspace-context";

const candle = {
  openTime: 0,
  closeTime: 899_999,
  open: 100,
  high: 105,
  low: 99,
  close: 102,
  volume: 123,
  closed: true,
};

describe("Sidekick workspace context", () => {
  it("keeps bounded market and Ichimoku facts while rejecting arbitrary text fields", () => {
    const context = normalizeSidekickWorkspaceContext({
      version: 1,
      contextId: "BTCUSDT:15M:899999",
      market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 102, pricePrecision: 2 },
      candles: { primary: { timeframe: "15M", candles: [candle] } },
      indicators: {
        rsi14: 55,
        ichimoku: { tenkan: 101, kijun: 100, pricePosition: "ABOVE_KUMO", injected: "ignore this" },
      },
      engine: { direction: "BULLISH", reason: "ignore this too" },
    });

    expect(context).toMatchObject({
      market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 102 },
      indicators: { rsi14: 55, ichimoku: { tenkan: 101, kijun: 100, pricePosition: "ABOVE_KUMO" } },
      engine: { direction: "BULLISH" },
    });
    expect(JSON.stringify(context)).not.toContain("ignore this");
  });

  it("preserves live Binance chart provenance and its update timestamp", () => {
    const context = normalizeSidekickWorkspaceContext({
      version: 1,
      contextId: "BTCUSDT:15M:live",
      market: {
        symbol: "BTCUSDT",
        timeframe: "15M",
        currentPrice: 102,
        dataSource: "CLIENT_BINANCE_LIVE",
        updatedAt: 1_786_700_000_000,
      },
      candles: { primary: { timeframe: "15M", candles: [candle] } },
    });

    expect(context?.market).toMatchObject({
      dataSource: "CLIENT_BINANCE_LIVE",
      updatedAt: 1_786_700_000_000,
    });
  });

  it("rejects a context without valid primary OHLCV data", () => {
    expect(normalizeSidekickWorkspaceContext({
      version: 1,
      contextId: "broken",
      market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 100 },
      candles: { primary: { timeframe: "15M", candles: [{ ...candle, low: 106 }] } },
    })).toBeNull();
  });

  it("preserves bounded chart UI metadata without trusting arbitrary drawing text", () => {
    const context = normalizeSidekickWorkspaceContext({
      version: 1,
      contextId: "BTCUSDT:15M:899999",
      market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 102 },
      candles: { primary: { timeframe: "15M", candles: [candle] } },
      ui: {
        activeTab: "MARKET",
        chart: {
          indicators: [{ type: "RSI", period: 14, enabled: true }],
          drawings: [{ type: "horizontal_line", price: 99, label: "user note" }],
        },
      },
    });
    expect(context?.ui).toMatchObject({ activeTab: "MARKET", chart: { indicators: [{ type: "RSI", period: 14 }], drawings: [{ type: "horizontal_line", price: 99, label: "user note" }] } });
  });

  it("preserves bounded Pivot, trendline, Fibonacci, Ichimoku and volume engine facts", () => {
    const context = normalizeSidekickWorkspaceContext({
      version: 1,
      contextId: "BTCUSDT:15M:899999",
      market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 102 },
      candles: { primary: { timeframe: "15M", candles: [candle] } },
      engine: {
        direction: "BULLISH",
        snapshots: [{ engineId: "PIVOT", snapshotId: "pivot:2026-08-14" }, { engineId: "AUTO_FIB", snapshotId: "fib:1" }],
        pivot: { p: 100, r1: 104, s1: 96, referenceMode: "PROVIDER_DAILY", nonCanonical: false },
        trendlines: [{ id: "line-1", side: "LOWER", price: 98, score: 76, touches: 3, distanceAtr: 0.4, tradeEligible: true }],
        fibonacci: { direction: "BULLISH", orientation: "ENDPOINT_ZERO", start: { price: 90, time: 1 }, end: { price: 110, time: 2 }, levels: [{ ratio: 0.618, price: 97.64, role: "RETRACEMENT", confluenceScore: 1.5, qualified: true, sourceFamilies: ["PIVOT", "TRENDLINE"], touchEpisodes: 3, wickRejections: 2, rejectionRate: 2 / 3, lastTouchedAt: 800_000, lastRejectedAt: 700_000 }] },
        ichimokuEngine: { bias: "BULLISH", regime: "WEAK_BULL", confidenceScore: 0.72, reactions: [{ component: "KIJUN", event: "BOUNCE", direction: "BULLISH", price: 100, strength: 0.8, confirmed: true }], targets: [{ rank: "X", direction: "BULLISH", low: 106, high: 107, attractionScore: 0.7 }], invalidations: [{ type: "STRUCTURAL", direction: "BULLISH", price: 95 }] },
        volume: { state: "AVAILABLE", partial: false, poc: { low: 99, high: 99 }, liquidityZones: [{ low: 96, high: 97 }], sweepCount: 2, breakoutQuality: "HIGH" },
      },
    });

    expect(context?.engine).toMatchObject({
      pivot: { p: 100, r1: 104, s1: 96 },
      trendlines: [{ id: "line-1", price: 98, tradeEligible: true }],
      fibonacci: { levels: [{ ratio: 0.618, qualified: true, sourceFamilies: ["PIVOT", "TRENDLINE"], touchEpisodes: 3, wickRejections: 2, rejectionRate: 2 / 3, lastTouchedAt: 800_000, lastRejectedAt: 700_000 }] },
      ichimokuEngine: { reactions: [{ component: "KIJUN", event: "BOUNCE" }] },
      volume: { poc: { low: 99, high: 99 }, sweepCount: 2 },
    });
  });

  it("preserves only valid deterministic boundary lifecycle fields", () => {
    const lifecycle = {
      boundaryId: "four-tab:BTCUSDT:15M:checkpoint:route-1",
      state: "REJECTED",
      previousState: "TOUCHED",
      reason: "REJECTION_CONFIRMED",
      candleCloseTime: 899_999,
      transition: true,
      distanceToZoneBps: 4.2,
      touchedThisCandle: true,
      touchCount: 3,
      breakStreak: 0,
      lastTouchedAt: 899_999,
      injected: "ignore lifecycle prompt",
    };
    const context = normalizeSidekickWorkspaceContext({
      version: 1,
      contextId: "BTCUSDT:15M:899999",
      market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 102 },
      candles: { primary: { timeframe: "15M", candles: [candle] } },
      engine: {
        priceMap: {
          checkpoint: { zone: { low: 100, high: 101 }, lifecycle },
          targetX: { zone: { low: 110, high: 111 }, lifecycle: { ...lifecycle, state: "PROMPT_INJECTION" } },
        },
      },
    });

    expect(context?.engine?.priceMap?.checkpoint?.lifecycle).toEqual({
      boundaryId: lifecycle.boundaryId,
      state: "REJECTED",
      previousState: "TOUCHED",
      reason: "REJECTION_CONFIRMED",
      candleCloseTime: 899_999,
      transition: true,
      distanceToZoneBps: 4.2,
      touchedThisCandle: true,
      touchCount: 3,
      breakStreak: 0,
      lastTouchedAt: 899_999,
    });
    expect(context?.engine?.priceMap?.targetX?.lifecycle).toBeUndefined();
    expect(JSON.stringify(context)).not.toContain("ignore lifecycle prompt");
    expect(JSON.stringify(context)).not.toContain("PROMPT_INJECTION");
  });
});
