import { describe, expect, it } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { TrendlineAnalysisRequest } from "./trendlineAnalysis";
import {
  prepareTrendlineWorkerAnalysis,
} from "./trendlineWorkerAnalysis";

const closed: BinanceFuturesKline = {
  openTime: 1,
  closeTime: 2,
  open: 100,
  high: 102,
  low: 99,
  close: 101,
  volume: 10,
};

const forming: BinanceFuturesKline = {
  openTime: Date.now(),
  closeTime: Date.now() + 60_000,
  open: 101,
  high: 103,
  low: 100,
  close: 102,
  volume: 5,
};

function request(overrides: Partial<TrendlineAnalysisRequest> = {}): TrendlineAnalysisRequest {
  return {
    symbol: "BTCUSDT",
    timeframe: "1H",
    tickSize: 0.1,
    klines: [closed, forming],
    ichimokuLevels: [100],
    ...overrides,
  };
}

describe("trendline worker publication identity", () => {
  it("does not invalidate closed-bar analysis for forming-candle price updates", () => {
    const first = prepareTrendlineWorkerAnalysis(request());
    const second = prepareTrendlineWorkerAnalysis(request({
      klines: [closed, { ...forming, close: 999, high: 1_000 }],
    }));
    expect(second.key).toBe(first.key);
  });

  it("changes identity for a closed-candle revision or market change", () => {
    const first = prepareTrendlineWorkerAnalysis(request());
    const revised = prepareTrendlineWorkerAnalysis(request({
      klines: [{ ...closed, close: 100.5 }, forming],
    }));
    const otherMarket = prepareTrendlineWorkerAnalysis(request({ symbol: "ETHUSDT" }));
    expect(revised.key).not.toBe(first.key);
    expect(otherMarket.key).not.toBe(first.key);
  });

  it("changes identity when Analysis Type changes native reaction sensitivity", () => {
    const enhanced = prepareTrendlineWorkerAnalysis(request({ analysisType: "enhanced" }));
    const original = prepareTrendlineWorkerAnalysis(request({ analysisType: "original" }));

    expect(enhanced.key).not.toBe(original.key);
    expect(enhanced.input.settings).toMatchObject({ reactionLeftBars: 5, reactionRightBars: 5 });
    expect(original.input.settings).toMatchObject({ reactionLeftBars: 13, reactionRightBars: 13 });
  });

  it("keeps worker identity stable for presentation-only score filtering", () => {
    const first = prepareTrendlineWorkerAnalysis(request());
    // `minimumScore` intentionally lives in TrendlineUiSettings only. A
    // legacy caller can still attach it at runtime, but it must not affect the
    // engine request identity.
    const legacyPresentationRequest = { ...request(), minimumScore: 95 } as TrendlineAnalysisRequest;
    const second = prepareTrendlineWorkerAnalysis(legacyPresentationRequest);
    expect(second.key).toBe(first.key);
  });

  it("keeps worker identity stable when external confluence changes", () => {
    const first = prepareTrendlineWorkerAnalysis(request({ ichimokuLevels: [100] }));
    const second = prepareTrendlineWorkerAnalysis(request({
      ichimokuLevels: [99, 101],
      pivotRecord: { p: 100, r1: 101, r2: 102, r3: 103, s1: 99, s2: 98, s3: 97 } as never,
    }));
    expect(second.key).toBe(first.key);
  });

  it("prepares a new market identity so callers never reuse an old output", () => {
    const nextRequest = request({ symbol: "ETHUSDT", timeframe: "4H" });
    const prepared = prepareTrendlineWorkerAnalysis(nextRequest);
    expect(prepared.input).toMatchObject({ symbol: "ETHUSDT", timeframe: "4H" });
    expect(prepared.closedCandleCount).toBe(1);
  });
});
