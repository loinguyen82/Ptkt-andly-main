import { describe, expect, it } from "vitest";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import {
  loadHistoricalStrategyData,
  MAX_STRATEGY_TESTER_BARS,
  STRATEGY_TESTER_TIMEFRAMES,
  strategyTesterTimeframeSupported,
} from "./strategyTesterLoader";

const contract: BinanceFuturesContract = {
  apiSymbol: "BTCUSDT",
  displaySymbol: "BTCUSDT",
  pair: "BTCUSDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  marginAsset: "USDT",
  contractType: "PERPETUAL",
  status: "TRADING",
  onboardDate: Date.UTC(2020, 0, 1),
  pricePrecision: 2,
  quantityPrecision: 3,
  tickSize: 0.1,
};

describe("Strategy Tester historical loader guards", () => {
  it("excludes edge timeframes that cannot provide independent MTF roles", () => {
    expect(strategyTesterTimeframeSupported("1M")).toBe(false);
    expect(strategyTesterTimeframeSupported("1W")).toBe(false);
    expect(strategyTesterTimeframeSupported("5M")).toBe(true);
    expect(strategyTesterTimeframeSupported("4H")).toBe(true);
    expect(STRATEGY_TESTER_TIMEFRAMES).not.toContain("1M");
    expect(STRATEGY_TESTER_TIMEFRAMES).not.toContain("1W");
  });

  it("rejects unsupported MTF roles before any historical request", async () => {
    await expect(loadHistoricalStrategyData({
      contract,
      timeframe: "1M",
      bars: 100,
      endCutoff: Date.UTC(2026, 7, 24, 0, 0, 0),
    })).rejects.toThrow(/independent lower\/higher MTF roles/);
  });

  it("rejects depth above the public 500-candle bound before network I/O", async () => {
    await expect(loadHistoricalStrategyData({
      contract,
      timeframe: "1H",
      bars: MAX_STRATEGY_TESTER_BARS + 1,
      endCutoff: Date.UTC(2026, 7, 24, 0, 0, 0),
    })).rejects.toThrow(/100-500 candles/);
  });
});
