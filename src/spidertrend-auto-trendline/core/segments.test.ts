import { describe, expect, it } from "vitest";
import { detectSegments } from "./segments";
import type { Candle } from "../types";

const candle = (time: number, open: number, high: number, low: number, close: number): Candle => ({
  time,
  open,
  high,
  low,
  close,
  closed: true,
});

describe("trendline island segmentation", () => {
  it("does not split overlapping volatile bars merely because open differs from prior close", () => {
    const candles = [
      candle(0, 100, 105, 95, 100),
      candle(1, 120, 125, 98, 110),
    ];

    expect(detectSegments(candles, [10, 10], 1, "RESPECT")).toEqual([
      { id: 0, startIndex: 0, endIndex: 1 },
    ]);
  });

  it("splits a true non-overlapping price gap against pre-gap ATR", () => {
    const candles = [
      candle(0, 100, 105, 95, 100),
      candle(1, 120, 125, 120, 122),
    ];

    expect(detectSegments(candles, [10, 10], 1, "RESPECT")).toEqual([
      { id: 0, startIndex: 0, endIndex: 0 },
      { id: 1, startIndex: 1, endIndex: 1 },
    ]);
  });
});
