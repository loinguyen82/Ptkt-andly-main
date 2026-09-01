import { describe, expect, it } from "vitest";
import { measureFibWickReactions } from "./reaction";
import type { AutoFibSnapshot, Candle } from "./types";

const snapshot: AutoFibSnapshot = {
  snapshotId: "fib-test",
  anchorVersion: 1,
  symbol: "BTCUSDT",
  timeframe: "4H",
  profile: { analysisType: "standard", profileVersion: "test" },
  input: "wick",
  orientation: "endpoint-zero",
  direction: "bullish",
  start: { index: 0, time: 0, price: 100, kind: "low", confirmedAtIndex: 2 },
  end: { index: 1, time: 1, price: 200, kind: "high", confirmedAtIndex: 2 },
  levels: [
    { ratio: 0, rawPrice: 200, displayPrice: 200, role: "end-anchor" },
    { ratio: 0.618, rawPrice: 138.2, displayPrice: 138.2, role: "retracement" },
    { ratio: 1, rawPrice: 100, displayPrice: 100, role: "start-anchor" },
  ],
  calculatedAt: 2,
  sourceBarCutoffIndex: 7,
  completionPolicyId: "test",
  completedAtIndex: 2,
};

const candle = (time: number, open: number, high: number, low: number, close: number, isClosed = true): Candle => ({
  time, open, high, low, close, isClosed,
});

describe("Fib wick reaction metric", () => {
  it("counts touch episodes after Fib completion and deduplicates consecutive touches", () => {
    const candles: Candle[] = [
      candle(0, 100, 110, 95, 105),
      candle(1, 180, 200, 175, 195),
      // Completion candle touches the future level but must not count.
      candle(2, 140, 145, 137.9, 144),
      // First episode: visible lower-wick rejection.
      candle(3, 145, 147, 137.9, 144),
      candle(4, 142, 143, 138.1, 139),
      candle(5, 151, 155, 150, 154),
      // Second episode: touches but closes through the level without a wick rejection.
      candle(6, 139.5, 140, 137.8, 137.9),
      candle(7, 151, 153, 150, 152),
    ];

    expect(measureFibWickReactions(snapshot, candles, 0.1)).toEqual([{
      ratio: 0.618,
      price: 138.2,
      touchEpisodes: 2,
      wickRejections: 1,
      rejectionRate: 0.5,
      lastTouchedAt: 6,
      lastRejectedAt: 3,
    }]);
  });

  it("does not count reactions that happened before the completed swing was known", () => {
    const delayedCompletion = { ...snapshot, completedAtIndex: 4 };
    const candles: Candle[] = [
      candle(0, 100, 110, 95, 105),
      candle(1, 180, 200, 175, 195),
      candle(2, 151, 155, 150, 154),
      // B is already confirmed, but C has not confirmed the completed swing yet.
      candle(3, 145, 147, 137.9, 144),
      // C confirmation/completion bar also must not count.
      candle(4, 145, 147, 137.9, 144),
      candle(5, 151, 155, 150, 154),
      // First reaction that is actually observable after completion.
      candle(6, 145, 147, 137.9, 144),
    ];

    expect(measureFibWickReactions(delayedCompletion, candles, 0.1)[0]).toMatchObject({
      touchEpisodes: 1,
      wickRejections: 1,
      rejectionRate: 1,
      lastTouchedAt: 6,
      lastRejectedAt: 6,
    });
  });

  it("ignores unclosed candles", () => {
    const candles: Candle[] = [
      candle(0, 100, 110, 95, 105),
      candle(1, 180, 200, 175, 195),
      candle(2, 150, 155, 145, 152),
      candle(3, 145, 147, 137.9, 144, false),
    ];
    expect(measureFibWickReactions(snapshot, candles, 0.1)[0]).toMatchObject({
      touchEpisodes: 0,
      wickRejections: 0,
      rejectionRate: 0,
    });
  });
});
