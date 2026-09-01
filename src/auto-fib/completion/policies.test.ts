import { describe, expect, it } from "vitest";
import { endStructuralPointConfirmed, failureToExtend, hybrid, priceDeviation, rightBars } from "./policies";
import type { Candle, CompletionContext, MoveInterval } from "../types";

const candle = (time: number, low: number, high: number): Candle => ({
  time,
  open: (low + high) / 2,
  high,
  low,
  close: (low + high) / 2,
  isClosed: true,
});

function context(candles: Candle[]): CompletionContext {
  const candidateInterval: MoveInterval = {
    structuralStartIndex: 0,
    structuralEndIndex: 1,
    direction: "bullish",
    rangeStartIndex: 0,
    rangeEndIndex: 1,
    completedAtIndex: -1,
    completionPolicyId: "test",
  };
  return { candles, points: [], candidateInterval, input: "wick" };
}

describe("Auto Fib completion policies", () => {
  it("completes at the structural endpoint's own causal confirmation", () => {
    const candles = [candle(0, 8, 9), candle(1, 9, 11), candle(2, 9, 10)];
    const base = context(candles);
    const candidateInterval: MoveInterval = { ...base.candidateInterval, completedAtIndex: 2 };
    expect(endStructuralPointConfirmed.evaluate({ ...base, candidateInterval })).toMatchObject({
      completed: true,
      confirmedAtIndex: 2,
      terminalExtremeIndex: 1,
      reason: "structural end confirmed",
    });
  });

  it("supports structural detectors that confirm on the endpoint bar", () => {
    const candles = [candle(0, 8, 9), candle(1, 9, 11)];
    const base = context(candles);
    const candidateInterval: MoveInterval = { ...base.candidateInterval, completedAtIndex: 1 };
    expect(endStructuralPointConfirmed.evaluate({ ...base, candidateInterval }).completed).toBe(true);
  });

  it("restarts failure-to-extend timing after a new directional extreme", () => {
    const candles = [candle(0, 8, 9), candle(1, 9, 11), candle(2, 10, 12), candle(3, 9.5, 11.5), candle(4, 10, 11)];
    expect(failureToExtend(2).evaluate(context(candles))).toMatchObject({
      completed: true,
      confirmedAtIndex: 4,
      terminalExtremeIndex: 2,
      metrics: { lastExtensionIndex: 2 },
    });
  });

  it("confirms a deviation against the latest extended move", () => {
    const candles = [candle(0, 8, 9), candle(1, 10, 12), candle(2, 12, 14), candle(3, 10, 12)];
    expect(priceDeviation(0.5).evaluate(context(candles))).toMatchObject({
      completed: true,
      confirmedAtIndex: 3,
      terminalExtremeIndex: 2,
      metrics: { terminalExtreme: 14, threshold: 11 },
    });
  });

  it("does not invent whether an extension or retracement happened first inside one OHLC bar", () => {
    const ambiguous = [candle(0, 8, 9), candle(1, 10, 12), candle(2, 10, 14)];
    expect(priceDeviation(0.5).evaluate(context(ambiguous)).completed).toBe(false);
    expect(priceDeviation(0.5).evaluate(context([...ambiguous, candle(3, 10, 12)]))).toMatchObject({
      completed: true,
      confirmedAtIndex: 3,
      terminalExtremeIndex: 2,
    });
  });

  it("chooses the earliest successful hybrid member", () => {
    const candles = [candle(0, 8, 9), candle(1, 10, 12), candle(2, 12, 14), candle(3, 10, 12), candle(4, 10, 11), candle(5, 9, 10), candle(6, 9, 10)];
    const result = hybrid(rightBars(5), priceDeviation(0.5)).evaluate(context(candles));
    expect(result.confirmedAtIndex).toBe(3);
    expect(result.reason).toContain("price-deviation-0.5");
  });

  it("rejects invalid policy parameters at construction", () => {
    expect(() => rightBars(-1)).toThrow("requiredBars");
    expect(() => failureToExtend(1.5)).toThrow("requiredBars");
    expect(() => priceDeviation(0)).toThrow("ratio");
  });
});
