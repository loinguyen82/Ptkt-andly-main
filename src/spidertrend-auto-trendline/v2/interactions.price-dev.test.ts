import { describe, expect, it } from "vitest";
import { evaluateLine } from "./interactions";
import { SPIDERTREND_CANONICAL_V2 } from "./profile";
import type { Candle, TrendlineGeometry } from "./types";

describe("Trendline formula price deviation", () => {
  it("uses raw (H + L) / 2 even when Drawing Input is Body", () => {
    const candles: Candle[] = [
      { time: 0, open: 9, high: 30, low: 0, close: 11 },
      { time: 1, open: 9, high: 30, low: 0, close: 11 },
    ];
    const line: TrendlineGeometry = {
      id: "body-price-dev",
      side: "RESISTANCE",
      anchorA: { index: 0, time: 0, price: 10, side: "RESISTANCE", isPointN: true, isPoint2N: false },
      anchorB: { index: 1, time: 1, price: 10, side: "RESISTANCE", isPointN: true, isPoint2N: false },
      slopePerBar: 0,
      intercept: 10,
      sourcePairs: [[0, 1]],
    };

    const result = evaluateLine(
      candles,
      line,
      { highN: [false, false], lowN: [false, false], high2N: [false, false], low2N: [false, false] },
      { startIndex: 0, endIndex: 1, mode: "LOCKED", snapshotId: "price-dev" },
      { ...SPIDERTREND_CANONICAL_V2, drawingInput: "BODY" },
    );

    const expected = 1 / 3; // |10 - ((30 + 0) / 2)| / 15
    expect(result.context.priceDev25).toBeCloseTo(expected);
    expect(result.context.priceDev50).toBeCloseTo(expected);
    expect(result.context.priceDev75).toBeCloseTo(expected);
  });
});