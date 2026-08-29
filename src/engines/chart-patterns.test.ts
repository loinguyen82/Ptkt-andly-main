import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import type { StructurePivot } from "./structure-hierarchy";
import {
  analyzeChartPatterns,
  detectActionableChartPatterns,
  type ChartPatternPolicy,
} from "./chart-patterns";

const policy: ChartPatternPolicy = {
  pivotWindow: 1,
  lookbackBars: 80,
  atrPeriod: 5,
  toleranceAtrFraction: 0.18,
  toleranceMinBps: 8,
  flatSlopeBpsPerBar: 2,
  minConvergenceFraction: 0.15,
  maxPostBreakoutBars: 8,
};

function candle(index: number, close = 100, closed = true): Candle {
  return {
    openTime: index * 60_000,
    closeTime: (index + 1) * 60_000 - 1,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 100,
    closed,
  };
}

function candles(count: number, closes: Readonly<Record<number, number>> = {}): Candle[] {
  return Array.from({ length: count }, (_, index) => candle(index, closes[index] ?? 100));
}

function pivot(id: string, kind: StructurePivot["kind"], index: number, price: number): StructurePivot {
  return {
    id,
    kind,
    index,
    price,
    confirmedAtIndex: index + 1,
    confirmedAtCloseTime: (index + 2) * 60_000 - 1,
  };
}

function symmetricalPivots(): StructurePivot[] {
  return [
    pivot("h1", "HIGH", 2, 110),
    pivot("l1", "LOW", 3, 90),
    pivot("h2", "HIGH", 6, 109),
    pivot("l2", "LOW", 7, 94),
    pivot("h3", "HIGH", 10, 108),
    pivot("l3", "LOW", 11, 98),
  ];
}

function candlesInside(pivots: readonly StructurePivot[], count = 14): Candle[] {
  const highs = pivots.filter((item) => item.kind === "HIGH").sort((left, right) => left.index - right.index);
  const lows = pivots.filter((item) => item.kind === "LOW").sort((left, right) => left.index - right.index);
  if (highs.length < 2 || lows.length < 2) return candles(count);
  const line = (items: readonly StructurePivot[], index: number) => {
    const first = items[0];
    const last = items.at(-1)!;
    const slope = (last.price - first.price) / (last.index - first.index);
    return first.price + slope * (index - first.index);
  };
  return Array.from({ length: count }, (_, index) => {
    const upper = line(highs, index);
    const lower = line(lows, index);
    return candle(index, upper > lower ? (upper + lower) / 2 : 100);
  });
}

function detect(sourceCandles: readonly Candle[], sourcePivots: readonly StructurePivot[]) {
  return detectActionableChartPatterns(sourceCandles, sourcePivots, 0.01, 1, policy);
}

describe("chart pattern lifecycle", () => {
  it("detects an in-force symmetrical triangle from five-plus confirmed pivot touches", () => {
    const pivots = symmetricalPivots();
    const result = detect(candlesInside(pivots), pivots);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      type: "SYMMETRICAL_TRIANGLE",
      state: "IN_FORCE",
      bias: "NEUTRAL",
      startIndex: 2,
      formedAtIndex: 12,
    });
    expect(result[0].pivotIds).toEqual(["h1", "h2", "h3", "l1", "l2", "l3"]);
    expect(result[0].currentWidth).toBeLessThan(result[0].startWidth);
    expect(result[0].score).toBeGreaterThan(0.7);
  });

  it("classifies ascending/descending triangles and rising/falling wedges with the same converging geometry", () => {
    const variants: Array<[string, StructurePivot[]]> = [
      ["ASCENDING_TRIANGLE", [
        pivot("h1", "HIGH", 2, 110), pivot("l1", "LOW", 3, 90), pivot("h2", "HIGH", 6, 110),
        pivot("l2", "LOW", 7, 94), pivot("h3", "HIGH", 10, 110), pivot("l3", "LOW", 11, 98),
      ]],
      ["DESCENDING_TRIANGLE", [
        pivot("h1", "HIGH", 2, 110), pivot("l1", "LOW", 3, 90), pivot("h2", "HIGH", 6, 106),
        pivot("l2", "LOW", 7, 90), pivot("h3", "HIGH", 10, 102), pivot("l3", "LOW", 11, 90),
      ]],
      ["RISING_WEDGE", [
        pivot("h1", "HIGH", 2, 100), pivot("l1", "LOW", 3, 90), pivot("h2", "HIGH", 6, 104),
        pivot("l2", "LOW", 7, 96), pivot("h3", "HIGH", 10, 108), pivot("l3", "LOW", 11, 102),
      ]],
      ["FALLING_WEDGE", [
        pivot("h1", "HIGH", 2, 110), pivot("l1", "LOW", 3, 100), pivot("h2", "HIGH", 6, 104),
        pivot("l2", "LOW", 7, 96), pivot("h3", "HIGH", 10, 98), pivot("l3", "LOW", 11, 92),
      ]],
    ];

    for (const [expected, pivots] of variants) {
      expect(detect(candlesInside(pivots), pivots)[0]?.type).toBe(expected);
    }
  });

  it("requires at least five touches so a four-pivot sketch is not treated as actionable", () => {
    const pivots = symmetricalPivots().slice(0, 4);
    expect(detect(candlesInside(pivots), pivots)).toEqual([]);
  });

  it("rejects geometry that price action stopped respecting before the pattern was fully confirmed", () => {
    const pivots = symmetricalPivots();
    const source = candlesInside(pivots);
    source[8] = candle(8, 120);
    expect(detect(source, pivots)).toEqual([]);
  });

  it("transitions only after a full closed-candle breakout and keeps the recent breakout briefly", () => {
    const pivots = symmetricalPivots();
    const source = candlesInside(pivots, 15);
    source[14] = candle(14, 108);
    const result = detect(source, pivots);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      state: "BREAKOUT_UP",
      breakoutIndex: 14,
      breakoutCloseTime: source[14].closeTime,
    });
  });

  it("drops already played-out breakouts after the bounded lifecycle window", () => {
    const pivots = symmetricalPivots();
    const source = candlesInside(pivots, 24);
    source[14] = candle(14, 108);
    expect(detect(source, pivots)).toEqual([]);
  });

  it("drops patterns whose apex is too deep in the past or whose convergence is too weak", () => {
    const stale = symmetricalPivots();
    expect(detect(candlesInside(stale, 30), stale)).toEqual([]);

    const almostParallel = [
      pivot("h1", "HIGH", 2, 110), pivot("l1", "LOW", 3, 90), pivot("h2", "HIGH", 6, 109.8),
      pivot("l2", "LOW", 7, 90.2), pivot("h3", "HIGH", 10, 109.6), pivot("l3", "LOW", 11, 90.4),
    ];
    expect(detect(candlesInside(almostParallel), almostParallel)).toEqual([]);
  });

  it("keeps forming candles out of the engine snapshot", () => {
    const closed = candles(12);
    const baselineContext: AnalysisContext = {
      symbol: "BTCUSDT",
      timeframe: "1H",
      timeframeRole: "PRIMARY_THESIS",
      candles: closed,
      asOfCloseTime: closed.at(-1)!.closeTime,
      tickSize: 0.01,
    };
    const forming = candle(12, 1_000, false);
    const baseline = analyzeChartPatterns(baselineContext, policy);
    const withForming = analyzeChartPatterns({
      ...baselineContext,
      candles: [...closed, forming],
    }, policy);

    expect(withForming.snapshotId).toBe(baseline.snapshotId);
    expect(withForming.payload).toEqual(baseline.payload);
  });

  it("validates bounded policy inputs", () => {
    const sourceCandles = candles(10);
    const source: AnalysisContext = {
      symbol: "BTCUSDT",
      timeframe: "1H",
      timeframeRole: "PRIMARY_THESIS",
      candles: sourceCandles,
      asOfCloseTime: sourceCandles.at(-1)!.closeTime,
      tickSize: 0.01,
    };
    expect(() => analyzeChartPatterns(source, { ...policy, pivotWindow: 0 })).toThrow("pivotWindow");
    expect(() => analyzeChartPatterns(source, { ...policy, minConvergenceFraction: 1 })).toThrow("minConvergenceFraction");
    expect(() => analyzeChartPatterns(source, { ...policy, maxPostBreakoutBars: -1 })).toThrow("maxPostBreakoutBars");
  });
});
