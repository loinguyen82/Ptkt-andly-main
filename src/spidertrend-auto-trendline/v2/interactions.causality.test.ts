import { describe, expect, it } from "vitest";
import { evaluateLine } from "./interactions";
import { SPIDERTREND_CANONICAL_V2 } from "./profile";
import type { Candle, ReactionFlags, TrendlineGeometry } from "./types";

const line: TrendlineGeometry = {
  id: "latest-touch-resistance",
  side: "RESISTANCE",
  anchorA: { index: 0, time: 0, price: 10, side: "RESISTANCE", isPointN: true, isPoint2N: false },
  anchorB: { index: 1, time: 1, price: 10, side: "RESISTANCE", isPointN: true, isPoint2N: false },
  slopePerBar: 0,
  intercept: 10,
  sourcePairs: [[0, 1]],
};

const flags = (length: number): ReactionFlags => ({
  highN: new Array<boolean>(length).fill(false),
  lowN: new Array<boolean>(length).fill(false),
  high2N: new Array<boolean>(length).fill(false),
  low2N: new Array<boolean>(length).fill(false),
});

const beforeTouch: Candle = { time: 0, open: 8, high: 9, low: 7, close: 8 };
const touch: Candle = { time: 1, open: 9, high: 10, low: 8, close: 9 };
const afterTouch: Candle = { time: 2, open: 8, high: 9, low: 7, close: 8 };

const profile = {
  ...SPIDERTREND_CANONICAL_V2,
  peaks: { ...SPIDERTREND_CANONICAL_V2.peaks, atrFactor: 0 },
};

describe("Trendline V2 adjacent-bar causality", () => {
  it("does not score a latest-bar touch as bounce/peak until the required next bar exists", () => {
    const pendingCandles = [beforeTouch, touch];
    const pending = evaluateLine(
      pendingCandles,
      line,
      flags(pendingCandles.length),
      { startIndex: 0, endIndex: 1, mode: "LOCKED", snapshotId: "pending" },
      profile,
    );

    expect(pending.context.hits).toBe(1);
    expect(pending.context.bounceUp).toBe(0);
    expect(pending.context.peaksUp).toBe(0);

    const confirmedCandles = [beforeTouch, touch, afterTouch];
    const confirmed = evaluateLine(
      confirmedCandles,
      line,
      flags(confirmedCandles.length),
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "confirmed" },
      profile,
    );

    expect(confirmed.context.hits).toBe(1);
    expect(confirmed.context.bounceUp).toBe(1);
    expect(confirmed.context.peaksUp).toBe(1);
  });

  it("does not read buffered candles beyond a locked truth window", () => {
    const bufferedCandles = [beforeTouch, touch, afterTouch];
    const locked = evaluateLine(
      bufferedCandles,
      line,
      flags(bufferedCandles.length),
      { startIndex: 0, endIndex: 1, mode: "LOCKED", snapshotId: "locked" },
      profile,
    );

    expect(locked.context.hits).toBe(1);
    expect(locked.context.bounceUp).toBe(0);
    expect(locked.context.peaksUp).toBe(0);

    const advanced = evaluateLine(
      bufferedCandles,
      line,
      flags(bufferedCandles.length),
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "advanced" },
      profile,
    );

    expect(advanced.context.hits).toBe(1);
    expect(advanced.context.bounceUp).toBe(1);
    expect(advanced.context.peaksUp).toBe(1);
  });
});
