import { describe, expect, it } from "vitest";
import type { Candle } from "../types";
import { aggregateCandles } from "./aggregate";

const MINUTE = 60_000;

function minuteCandle(index: number, volume?: number): Candle {
  const open = 100 + index;
  return {
    symbol: "BTCUSDT",
    timeframe: "1M",
    openTime: index * MINUTE,
    closeTime: (index + 1) * MINUTE - 1,
    open,
    high: open + 2,
    low: open - 1,
    close: open + 1,
    volume,
    isClosed: true,
  };
}

describe("aggregateCandles", () => {
  it("recognizes a complete Binance-style bucket whose close time is inclusive", () => {
    const result = aggregateCandles(
      Array.from({ length: 15 }, (_, index) => minuteCandle(index, index + 1)),
      "15M",
    );

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      openTime: 0,
      closeTime: 15 * MINUTE - 1,
      open: 100,
      high: 116,
      low: 99,
      close: 115,
      volume: 120,
      isClosed: true,
    });
  });

  it("does not publish a bucket with a missing source candle as closed", () => {
    const candles = Array.from({ length: 15 }, (_, index) => minuteCandle(index));
    candles.splice(7, 1);

    expect(aggregateCandles(candles, "15M")).toEqual([]);
    expect(aggregateCandles(candles, "15M", { includeIncomplete: true })[0]?.isClosed).toBe(false);
  });

  it("preserves an absent volume instead of inventing zero volume", () => {
    const candles = Array.from({ length: 15 }, (_, index) => minuteCandle(index));
    expect(aggregateCandles(candles, "15M")[0]?.volume).toBeUndefined();
  });

  it("rejects incompatible aggregation and mixed source streams", () => {
    expect(() => aggregateCandles([minuteCandle(0)], "1M")).not.toThrow();
    expect(() => aggregateCandles([
      minuteCandle(0),
      { ...minuteCandle(1), symbol: "ETHUSDT" },
    ], "15M")).toThrow(/share symbol and timeframe/);
    expect(() => aggregateCandles([
      { ...minuteCandle(0), timeframe: "15M" },
    ], "5M")).toThrow(/integer multiple/);
  });
});
