import { describe, expect, it } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { spiderCandleFromBinance } from "./binance-adapter";

const candle = (isClosed?: boolean): BinanceFuturesKline => ({
  openTime: 1,
  closeTime: 10,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed,
});

describe("Binance Ichimoku candle adapter", () => {
  it("accepts an exchange-confirmed candle at the exact analysis cutoff", () => {
    expect(spiderCandleFromBinance(candle(true), "BTCUSDT", "4H", 10).isClosed).toBe(true);
  });

  it("never promotes an explicitly forming candle", () => {
    expect(spiderCandleFromBinance(candle(false), "BTCUSDT", "4H", 20).isClosed).toBe(false);
  });

  it("requires an explicit exchange-final marker", () => {
    expect(spiderCandleFromBinance(candle(), "BTCUSDT", "4H", 10).isClosed).toBe(false);
    expect(spiderCandleFromBinance(candle(), "BTCUSDT", "4H", 11).isClosed).toBe(false);
  });

  it("keeps an explicitly non-final candle out even after the local cutoff", () => {
    expect(spiderCandleFromBinance(candle(false), "BTCUSDT", "4H", 1_000).isClosed).toBe(false);
  });
});
