import { describe, expect, it, vi } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { autoTrendlineCandle } from "./binance-adapter";

const kline: BinanceFuturesKline = { openTime: 1, closeTime: 2, open: 100, high: 110, low: 90, close: 105, volume: 10 };

describe("autoTrendlineCandle", () => {
  it("honors the exchange closure flag instead of wall-clock inference", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000);
    expect(autoTrendlineCandle({ ...kline, isClosed: false }).closed).toBe(false);
    expect(autoTrendlineCandle({ ...kline, closeTime: 2_000, isClosed: true }).closed).toBe(true);
    vi.restoreAllMocks();
  });

  it("uses an injected clock only for legacy inputs without closure provenance", () => {
    expect(autoTrendlineCandle({ ...kline, closeTime: 2 }, "WICK", 1_000).closed).toBe(true);
    expect(autoTrendlineCandle({ ...kline, closeTime: 2 }, "WICK", 1).closed).toBe(false);
  });

  it("uses body extremes when requested", () => {
    expect(autoTrendlineCandle(kline, "BODY")).toMatchObject({ high: 105, low: 100 });
    expect(autoTrendlineCandle(kline, "WICK")).toMatchObject({ high: 110, low: 90 });
  });
});
