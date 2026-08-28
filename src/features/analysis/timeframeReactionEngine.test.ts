import { describe, expect, it } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { EngineOutput, Trendline, TrendlineSide } from "@/spidertrend-auto-trendline";
import {
  analyzeStructuralReactionLevels,
  selectNearestReactionLevel,
  selectTimeframeReactionLevels,
  type TimeframeReactionLevel,
} from "./timeframeReactionEngine";

const line = (id: string, side: TrendlineSide, price: number, score: number, reactions = 2): Trendline => ({
  id,
  geometry: {
    id: `${id}:geometry`,
    side,
    anchorA: { id: `${id}:a`, index: 0, time: 1, price, side, segmentId: 0, confirmedAtIndex: 1 },
    anchorB: { id: `${id}:b`, index: 1, time: 2, price, side, segmentId: 0, confirmedAtIndex: 2 },
    scaleMode: "LINEAR",
    slope: 0,
    intercept: price,
  },
  features: {
    hits: 4,
    points: 3,
    points2x: 1,
    pointsHigh: 1,
    pointsLow: 1,
    pointsHigh2x: 1,
    pointsLow2x: 1,
    bounceUp: side === "LOWER" ? reactions : 0,
    bounceDown: side === "UPPER" ? reactions : 0,
    peaksUp: 1,
    peaksDown: 1,
    violations: 0,
    length: 10,
    seriesLength: 20,
    priceDev25: 0,
    priceDev50: 0,
    priceDev75: 0,
    rawPriceDev25: 0,
    rawPriceDev50: 0,
    rawPriceDev75: 0,
    currentDistance: 0,
    currentDistanceAtr: 1,
    tradeEligible: true,
    touches: [],
  },
  nomination: { lineId: id, ownerFormulaId: "test", ownerTrendSetId: "test", bestPercentile: 1, rawOwnerScore: score },
  semanticTrendSetId: "test",
  displayColor: "#fff",
  score: { totalScore: score, rejectionScore: score, touchScore: score, violationScore: 100, confluenceScore: 0, proximityScore: 100, reasons: [] },
  membership: { inAll: true, inMoreLines: true, inMostRelevant: true },
});

const output = (lines: readonly Trendline[]): EngineOutput => ({
  snapshotId: "reaction-test",
  symbol: "BTC/USDT",
  timeframe: "15M",
  allLines: lines,
  moreLines: lines,
  mostRelevantLines: lines,
  diagnostics: {
    candleCount: 20,
    segmentCount: 1,
    reactionHighCount: 1,
    reactionLowCount: 1,
    latentPairCount: 2,
    generatedGeometryCount: lines.length,
    cappedGeometryCount: lines.length,
    dedupedGeometryCount: lines.length,
    allCount: lines.length,
    moreCount: lines.length,
    mostRelevantCount: lines.length,
    capApplied: false,
    runtimeMs: 1,
    warnings: [],
  },
});

function reactionLevel(
  price: number,
  distancePercent: number,
  score: number,
  sourceKind: "TRENDLINE" | "STRUCTURE",
  sourceObjectId: string,
): TimeframeReactionLevel {
  return {
    price,
    distancePercent,
    score,
    touches: 2,
    confirmedReactions: 2,
    sourceKind,
    sourceObjectId,
    asOfCloseTime: 1_000,
  };
}

describe("timeframe reaction engine", () => {
  it("builds independent confirmed reaction clusters from closed timeframe candles", () => {
    const candles: BinanceFuturesKline[] = Array.from({ length: 40 }, (_, index) => ({
      openTime: index * 60_000,
      closeTime: (index + 1) * 60_000,
      open: 100,
      high: [5, 15, 25].includes(index) ? 110 : 102,
      low: [10, 20, 30].includes(index) ? 90 : 98,
      close: 100,
      volume: 100,
      isClosed: true,
    }));

    const levels = analyzeStructuralReactionLevels(candles, 0.1);
    expect(levels.short).toMatchObject({
      price: 110,
      confirmedReactions: 3,
      sourceKind: "STRUCTURE",
      sourceObjectId: "structure-reaction:UPPER:110",
      asOfCloseTime: 2_400_000,
    });
    expect(levels.long).toMatchObject({
      price: 90,
      confirmedReactions: 3,
      sourceKind: "STRUCTURE",
      sourceObjectId: "structure-reaction:LOWER:90",
      asOfCloseTime: 2_400_000,
    });
  });

  it("returns resistance above price and support below price", () => {
    const levels = selectTimeframeReactionLevels(output([
      line("resistance", "UPPER", 5_000.04, 78),
      line("support", "LOWER", 4_800.04, 74),
    ]), 4_900, 0.1, 60, 1_700_000_000_000);

    expect(levels.short).toMatchObject({
      price: 5_000,
      score: 78,
      confirmedReactions: 2,
      sourceKind: "TRENDLINE",
      sourceObjectId: "trendline:15M:resistance",
      asOfCloseTime: 1_700_000_000_000,
    });
    expect(levels.long).toMatchObject({
      price: 4_800,
      score: 74,
      confirmedReactions: 2,
      sourceKind: "TRENDLINE",
      sourceObjectId: "trendline:15M:support",
      asOfCloseTime: 1_700_000_000_000,
    });
  });

  it("prefers the nearest qualified level over a farther higher-score trendline", () => {
    const levels = selectTimeframeReactionLevels(output([
      line("far-resistance", "UPPER", 5_300, 99, 4),
      line("near-resistance", "UPPER", 4_950, 61, 1),
      line("far-support", "LOWER", 4_400, 98, 4),
      line("near-support", "LOWER", 4_850, 62, 1),
    ]), 4_900, 0.1, 60, 1_700_000_000_000);

    expect(levels.short?.sourceObjectId).toBe("trendline:15M:near-resistance");
    expect(levels.short?.price).toBe(4_950);
    expect(levels.long?.sourceObjectId).toBe("trendline:15M:near-support");
    expect(levels.long?.price).toBe(4_850);
  });

  it("chooses the nearest qualified source instead of always preferring trendline over structure", () => {
    const fartherTrendline = reactionLevel(5_300, 8.16, 95, "TRENDLINE", "trendline:15M:far");
    const nearerStructure = reactionLevel(4_980, 1.63, 72, "STRUCTURE", "structure-reaction:UPPER:4980");

    expect(selectNearestReactionLevel(fartherTrendline, nearerStructure)).toBe(nearerStructure);
  });

  it("uses score as a tie-breaker only when qualified levels are equally near", () => {
    const lowerScore = reactionLevel(4_980, 1.5, 70, "STRUCTURE", "structure-reaction:UPPER:4980");
    const higherScore = reactionLevel(4_980, 1.5, 88, "TRENDLINE", "trendline:15M:4980");

    expect(selectNearestReactionLevel(lowerScore, higherScore)).toBe(higherScore);
  });

  it("keeps the legacy selector call valid without inventing a candle cutoff", () => {
    const levels = selectTimeframeReactionLevels(output([
      line("resistance", "UPPER", 5_000, 78),
    ]), 4_900, 0.1);

    expect(levels.short).toMatchObject({
      sourceKind: "TRENDLINE",
      sourceObjectId: "trendline:15M:resistance",
    });
    expect(levels.short).not.toHaveProperty("asOfCloseTime");
  });

  it("does not publish weak, unconfirmed, or directionally invalid levels", () => {
    const levels = selectTimeframeReactionLevels(output([
      line("weak-resistance", "UPPER", 5_000, 59),
      line("unconfirmed-support", "LOWER", 4_800, 90, 0),
      line("upper-below-price", "UPPER", 4_700, 95),
    ]), 4_900, 0.1);

    expect(levels).toEqual({ short: undefined, long: undefined });
  });

  it("excludes a source row whose closure provenance is missing", () => {
    const candles: BinanceFuturesKline[] = Array.from({ length: 40 }, (_, index) => ({
      openTime: index * 60_000,
      closeTime: (index + 1) * 60_000,
      open: 100,
      high: [5, 15, 25].includes(index) ? 110 : 102,
      low: [10, 20, 30].includes(index) ? 90 : 98,
      close: 100,
      volume: 100,
    }));

    expect(analyzeStructuralReactionLevels(candles, 0.1)).toEqual({});
  });
});
