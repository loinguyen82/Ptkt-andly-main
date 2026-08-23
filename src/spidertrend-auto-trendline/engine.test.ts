import { describe, expect, it } from "vitest";
import { SpidertrendAutoTrendlineEngine } from "./engine";
import { generateTradeSignals } from "./signals";
import type { Candle, Trendline, TrendlineFeatures, TrendlineGeometry } from "./types";

function zigzag(count = 120): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const center = 100 + Math.sin(index / 4) * 8 + index * 0.02;
    return { time: index, open: center - 0.5, high: center + 1, low: center - 1, close: center + 0.5, volume: 100 + index, closed: true };
  });
}

const baseFeatures: TrendlineFeatures = {
  hits: 3, points: 1, points2x: 0, pointsHigh: 1, pointsLow: 0, pointsHigh2x: 0, pointsLow2x: 0,
  bounceUp: 0, bounceDown: 0, peaksUp: 0, peaksDown: 0, violations: 0, length: 3, seriesLength: 3,
  priceDev25: 1, priceDev50: 1, priceDev75: 1, rawPriceDev25: 0, rawPriceDev50: 0, rawPriceDev75: 0,
  currentDistance: 0, currentDistanceAtr: 0, tradeEligible: true, touches: [],
};

function cleanZigzag(count = 120): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const center = 100 + Math.sin(index / 4) * 8 + index * 0.02;
    return {
      time: index,
      open: center - 0.5,
      high: center + 1,
      low: center - 1,
      close: center + 0.5,
      volume: 100 + index,
      closed: true,
    };
  });
}

function horizontalLine(id: string, side: "UPPER" | "LOWER", price: number, tradeEligible = true): Trendline {
  const pointA = { id: `${id}:a`, index: 0, time: 0, price, side, segmentId: 0, confirmedAtIndex: 0 };
  const pointB = { id: `${id}:b`, index: 1, time: 1, price, side, segmentId: 0, confirmedAtIndex: 1 };
  const geometry: TrendlineGeometry = { id, side, anchorA: pointA, anchorB: pointB, scaleMode: "LINEAR", slope: 0, intercept: price };
  return {
    id,
    geometry,
    features: { ...baseFeatures, tradeEligible },
    nomination: { lineId: id, ownerFormulaId: "f", ownerTrendSetId: "set", bestPercentile: 1, rawOwnerScore: 1 },
    semanticTrendSetId: "set",
    displayColor: "#fff",
    membership: { inAll: true, inMoreLines: false, inMostRelevant: true },
  };
}

describe("Spidertrend auto trendline engine contracts", () => {
  it("fingerprints historical revisions even when the last candle time is unchanged", () => {
    const candles = zigzag();
    const engine = new SpidertrendAutoTrendlineEngine();
    const first = engine.analyze({ symbol: "BTCUSDT", timeframe: "1H", candles, tickSize: 0.1 });
    const revised = candles.map((bar, index) => index === 0 ? { ...bar, high: bar.high + 0.1 } : bar);
    const second = engine.analyze({ symbol: "BTCUSDT", timeframe: "1H", candles: revised, tickSize: 0.1 });
    expect(second.snapshotId).not.toBe(first.snapshotId);
  });

  it("ignores the deprecated Pivot range in native output identity and selection", () => {
    const engine = new SpidertrendAutoTrendlineEngine();
    const baseline = engine.analyze({ symbol: "BTCUSDT", timeframe: "1H", candles: zigzag(), tickSize: 0.1 });
    const withLegacyRange = engine.analyze({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles: zigzag(),
      tickSize: 0.1,
      pivotRange: { s3: 80, r3: 120 },
    });

    expect(withLegacyRange.snapshotId).toBe(baseline.snapshotId);
    expect(withLegacyRange.mostRelevantLines.map((line) => line.id)).toEqual(
      baseline.mostRelevantLines.map((line) => line.id),
    );
  });

  it("ignores external confluence in native output identity, selection, and score", () => {
    const engine = new SpidertrendAutoTrendlineEngine();
    const baseline = engine.analyze({ symbol: "BTCUSDT", timeframe: "1H", candles: zigzag(), tickSize: 0.1 });
    const withExternalLevels = engine.analyze({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles: zigzag(),
      tickSize: 0.1,
      confluenceLevels: [{ price: 100, strength: 1 }],
    });

    expect(withExternalLevels.snapshotId).toBe(baseline.snapshotId);
    expect(withExternalLevels.mostRelevantLines).toEqual(baseline.mostRelevantLines);
  });

  it("renormalizes native score after external confluence is composed later", () => {
    const output = new SpidertrendAutoTrendlineEngine().analyze({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles: cleanZigzag(),
      tickSize: 0.1,
    });
    const scoredLine = output.allLines.find((line) => (line.score?.totalScore ?? 0) > 0);
    const score = scoredLine?.score;
    expect(score).toBeDefined();

    const unnormalized = score!.rejectionScore * 0.35
      + score!.touchScore * 0.2
      + score!.violationScore * 0.1
      + score!.proximityScore * 0.1
      + scoredLine!.nomination.bestPercentile * 100 * 0.15;
    expect(score!.confluenceScore).toBe(0);
    expect(score!.totalScore).toBe(Math.min(100, Math.round(unnormalized / 0.9)));
    expect(score!.totalScore).toBeGreaterThan(Math.round(unnormalized));
  });

  it("selects More Lines from the complete deduped universe", () => {
    const output = new SpidertrendAutoTrendlineEngine().analyze({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles: zigzag(),
      tickSize: 0.01,
      pivotRange: { s3: 80, r3: 120 },
      settings: { moreLinesPolicy: { mode: "LOOSE_GLOBAL_PERCENTILE", percentile: 0.5 } },
    });
    expect(output.allLines.length).toBeGreaterThan(0);
    expect(output.moreLines.length).toBeGreaterThanOrEqual(Math.max(1, Math.ceil(output.allLines.length * 0.5)));
    expect(output.mostRelevantLines.every((line) => output.moreLines.some((candidate) => candidate.id === line.id))).toBe(true);
    expect(output.moreLines.every((line) => line.membership.inMoreLines)).toBe(true);
  });

  it("ships a usable default More Lines view", () => {
    const output = new SpidertrendAutoTrendlineEngine().analyze({ symbol: "BTCUSDT", timeframe: "1H", candles: zigzag(), tickSize: 0.01 });
    expect(output.moreLines.length).toBeGreaterThanOrEqual(Math.max(1, Math.ceil(output.allLines.length * 0.1)));
    expect(output.mostRelevantLines.every((line) => output.moreLines.some((candidate) => candidate.id === line.id))).toBe(true);
  });

  it("rejects invalid tick metadata", () => {
    expect(() => new SpidertrendAutoTrendlineEngine().analyze({ symbol: "BTCUSDT", timeframe: "1H", candles: zigzag(), tickSize: 0 })).toThrow("tickSize");
  });

  it("rejects unsafe engine settings and non-finite formula output", () => {
    const engine = new SpidertrendAutoTrendlineEngine();
    expect(() => engine.analyze({
      symbol: "BTCUSDT", timeframe: "1H", candles: zigzag(), tickSize: 0.1,
      settings: { touchTickTolerance: -1 },
    })).toThrow("touchTickTolerance");
    expect(() => engine.analyze({
      symbol: "BTCUSDT", timeframe: "1H", candles: zigzag(), tickSize: 0.1,
      settings: { formulas: [{ id: "invalid", name: "invalid", expression: "1 / 0", trendSetId: "test", displayColor: "#fff", directionHint: "BOTH" }] },
    })).toThrow("finite");
  });
});

describe("trendline trade signal crossings", () => {
  it("emits a breakout only after the next closed candle confirms the first crossing close", () => {
    const confirmed: Candle[] = [
      { time: 0, open: 9, high: 9.5, low: 8.5, close: 9, closed: true },
      { time: 1, open: 9, high: 12, low: 8.5, close: 11, closed: true },
      { time: 2, open: 11, high: 13, low: 10.5, close: 12, closed: true },
    ];
    const lines = [horizontalLine("source", "UPPER", 10), horizontalLine("target", "UPPER", 20)];
    const signals = generateTradeSignals({ symbol: "BTCUSDT", timeframe: "1H", candles: confirmed, lines, tickSize: 0.1 });
    expect(signals.map((signal) => signal.type)).toContain("LONG_BREAKOUT");

    const firstCrossOnly: Candle[] = [
      { time: 0, open: 9, high: 9.5, low: 8.5, close: 9, closed: true },
      { time: 1, open: 9, high: 10, low: 8.5, close: 9, closed: true },
      { time: 2, open: 9, high: 12, low: 8, close: 11, closed: true },
    ];
    expect(generateTradeSignals({ symbol: "BTCUSDT", timeframe: "1H", candles: firstCrossOnly, lines, tickSize: 0.1 }).map((signal) => signal.type)).not.toContain("LONG_BREAKOUT");
  });

  it("rejects a one-candle false breakout reclaim and equality on confirmation", () => {
    const lines = [horizontalLine("source", "UPPER", 10), horizontalLine("target", "UPPER", 20)];
    const reclaimed: Candle[] = [
      { time: 0, open: 9, high: 9.5, low: 8.5, close: 9, closed: true },
      { time: 1, open: 9, high: 12, low: 8.5, close: 11, closed: true },
      { time: 2, open: 11, high: 11.2, low: 8.8, close: 9.5, closed: true },
    ];
    const equalConfirmation = reclaimed.map((bar, index) => index === 2 ? { ...bar, close: 10, high: 11.2 } : bar);

    expect(generateTradeSignals({ symbol: "BTCUSDT", timeframe: "1H", candles: reclaimed, lines, tickSize: 0.1 }).map((signal) => signal.type)).not.toContain("LONG_BREAKOUT");
    expect(generateTradeSignals({ symbol: "BTCUSDT", timeframe: "1H", candles: equalConfirmation, lines, tickSize: 0.1 }).map((signal) => signal.type)).not.toContain("LONG_BREAKOUT");
  });

  it("applies the same two-close confirmation policy to bearish breakdowns", () => {
    const candles: Candle[] = [
      { time: 0, open: 11, high: 11.5, low: 10.5, close: 11, closed: true },
      { time: 1, open: 11, high: 11.2, low: 8, close: 9, closed: true },
      { time: 2, open: 9, high: 9.5, low: 7.5, close: 8, closed: true },
    ];
    const signals = generateTradeSignals({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles,
      lines: [horizontalLine("source", "LOWER", 10), horizontalLine("target", "LOWER", 0)],
      tickSize: 0.1,
    });

    expect(signals.map((signal) => signal.type)).toContain("SHORT_BREAKDOWN");
  });

  it("does not use an unconfirmed two-anchor line as a trade target", () => {
    const candles: Candle[] = [
      { time: 0, open: 9, high: 9.5, low: 8.5, close: 9, closed: true },
      { time: 1, open: 9, high: 12, low: 8.5, close: 11, closed: true },
      { time: 2, open: 11, high: 13, low: 10.5, close: 12, closed: true },
    ];

    const signals = generateTradeSignals({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles,
      lines: [
        horizontalLine("source", "UPPER", 10),
        horizontalLine("unconfirmed-target", "UPPER", 20, false),
      ],
      tickSize: 0.1,
    });

    expect(signals).toEqual([]);
  });
});
