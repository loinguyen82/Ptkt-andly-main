import { describe, expect, it } from "vitest";
import { DEFAULT_ENGINE_SETTINGS } from "../config";
import { extractFeatures } from "./features";
import type { Candle, TrendlineGeometry } from "../types";

const support: TrendlineGeometry = {
  id: "support",
  side: "LOWER",
  anchorA: { id: "a", index: 0, time: 0, price: 100, side: "LOWER", segmentId: 0, confirmedAtIndex: 0 },
  anchorB: { id: "b", index: 1, time: 1, price: 100, side: "LOWER", segmentId: 0, confirmedAtIndex: 1 },
  scaleMode: "LINEAR",
  slope: 0,
  intercept: 100,
};

const resistance: TrendlineGeometry = {
  ...support,
  id: "resistance",
  side: "UPPER",
  anchorA: { ...support.anchorA, side: "UPPER" },
  anchorB: { ...support.anchorB, side: "UPPER" },
};

function candle(time: number, close: number): Candle {
  return {
    time,
    open: close,
    high: Math.max(close, 100),
    low: Math.min(close, 100),
    close,
    closed: true,
  };
}

function violations(candles: Candle[], line = support): number {
  return extractFeatures(
    candles,
    candles.map(() => 1),
    line,
    0.1,
    DEFAULT_ENGINE_SETTINGS,
  ).violations;
}

describe("trendline violations", () => {
  it("counts only a breach transition confirmed by the following candle", () => {
    expect(violations([
      candle(0, 101),
      candle(1, 101),
      candle(2, 99),
      candle(3, 98),
      candle(4, 101),
      candle(5, 99),
    ])).toBe(1);
  });

  it("does not count a one-candle false break that immediately reclaims support", () => {
    expect(violations([
      candle(0, 101),
      candle(1, 101),
      candle(2, 99),
      candle(3, 101),
    ])).toBe(0);
  });

  it("does not count a breach on the newest candle before confirmation exists", () => {
    expect(violations([
      candle(0, 101),
      candle(1, 101),
      candle(2, 99),
    ])).toBe(0);
  });

  it("treats a close exactly on the line as non-violation", () => {
    expect(violations([
      candle(0, 101),
      candle(1, 100),
      candle(2, 100),
      candle(3, 99),
    ])).toBe(0);
  });

  it("applies the same confirmation policy to resistance breaks", () => {
    expect(violations([
      candle(0, 99),
      candle(1, 99),
      candle(2, 101),
      candle(3, 102),
    ], resistance)).toBe(1);
  });
});
