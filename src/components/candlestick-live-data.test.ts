import { describe, expect, it, vi } from "vitest";
import type { CandlestickData, UTCTimestamp } from "lightweight-charts";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import {
  buildLiveCandlestickBar,
  replaceClosedCandlestickSeriesData,
} from "./candlestick-live-data";

const bar = (time: number, open = 100, high = 105, low = 95, close = 101): BinanceFuturesKline => ({
  openTime: time * 1_000,
  closeTime: (time + 60) * 1_000,
  open,
  high,
  low,
  close,
  volume: 1,
});

const previous = (time: number): CandlestickData<UTCTimestamp> => ({
  time: time as UTCTimestamp,
  open: 90,
  high: 110,
  low: 80,
  close: 100,
});

describe("live candlestick updates", () => {
  it("creates a new running bar instead of rewriting the latest closed bar", () => {
    expect(buildLiveCandlestickBar(previous(100), bar(200), 103)).toEqual({
      time: 200,
      open: 100,
      high: 105,
      low: 95,
      close: 103,
    });
  });

  it("keeps accumulated wicks when updating the same running bar", () => {
    expect(buildLiveCandlestickBar(previous(200), bar(200), 102)).toEqual({
      time: 200,
      open: 100,
      high: 110,
      low: 80,
      close: 102,
    });
  });

  it("ignores stale or absent running candles", () => {
    expect(buildLiveCandlestickBar(previous(200), bar(100), 102)).toBeNull();
    expect(buildLiveCandlestickBar(previous(200), undefined, 102)).toBeNull();
  });

  it("falls back to the streamed close when the ticker is unavailable", () => {
    expect(buildLiveCandlestickBar(previous(100), bar(200), Number.NaN)?.close).toBe(101);
  });

  it("restores the running candle immediately after official history is replaced", () => {
    const setData = vi.fn();
    const update = vi.fn();
    const closed = [previous(100)];

    const latest = replaceClosedCandlestickSeriesData(
      { setData, update },
      closed,
      bar(200),
      103,
    );

    expect(setData).toHaveBeenCalledWith(closed);
    expect(update).toHaveBeenCalledWith({
      time: 200,
      open: 100,
      high: 105,
      low: 95,
      close: 103,
    });
    expect(latest).toEqual(update.mock.calls[0]?.[0]);
  });
});
