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

describe("trendline violations", () => {
  it("counts breach transitions instead of every bar that remains beyond support", () => {
    const candles = [
      candle(0, 101),
      candle(1, 101),
      candle(2, 99),
      candle(3, 98),
      candle(4, 101),
      candle(5, 99),
    ];

    const features = extractFeatures(
      candles,
      candles.map(() => 1),
      support,
      0.1,
      DEFAULT_ENGINE_SETTINGS,
    );

    expect(features.violations).toBe(2);
  });
});
