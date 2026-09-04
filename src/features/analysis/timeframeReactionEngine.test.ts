import { describe, expect, it, vi } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { EngineOutput, Trendline, TrendlineSide } from "@/spidertrend-auto-trendline";
import {
  analyzeStructuralReactionLevels,
  analyzeTimeframeReactionLevels,
  selectTimeframeReactionLevels,
} from "./timeframeReactionEngine";

const runtime = vi.hoisted(() => ({ analyze: vi.fn() }));

vi.mock("./trendlineRuntime", () => ({
  analyzeTrendlineRuntime: runtime.analyze,
}));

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

const structuralCandles = (): BinanceFuturesKline[] => Array.from({ length: 40 }, (_, index) => ({
  openTime: index * 60_000,
  closeTime: (index + 1) * 60_000,
  open: 100,
  high: [5, 15, 25].includes(index) ? 110 : 102,
  low: [10, 20, 30].includes(index) ? 90 : 98,
  close: 100,
  volume: 100,
  isClosed: true,
}));

describe("timeframe reaction engine", () => {
  it("builds independent confirmed reaction clusters from closed timeframe candles", () => {
    const levels = analyzeStructuralReactionLevels(structuralCandles(), 0.1);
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

  it("returns a red short level above price and a green long level below price", () => {
    const levels = selectTimeframeReactionLevels(output([
      line("short", "UPPER", 5_000.04, 78),
      line("long", "LOWER", 4_800.04, 74),
    ]), 4_900, 0.1, 60, 1_700_000_000_000);

    expect(levels.short).toMatchObject({
      price: 5_000,
      score: 78,
      confirmedReactions: 2,
      sourceKind: "TRENDLINE",
      sourceObjectId: "trendline:15M:short",
      asOfCloseTime: 1_700_000_000_000,
    });
    expect(levels.long).toMatchObject({
      price: 4_800,
      score: 74,
      confirmedReactions: 2,
      sourceKind: "TRENDLINE",
      sourceObjectId: "trendline:15M:long",
      asOfCloseTime: 1_700_000_000_000,
    });
  });

  it("ranks long and short independently across trendline and structural sources", () => {
    runtime.analyze.mockReturnValue(output([
      line("short-weaker", "UPPER", 108, 60, 1),
      line("long-strong", "LOWER", 92, 100, 4),
    ]));

    const levels = analyzeTimeframeReactionLevels({
      symbol: "BTCUSDT",
      timeframe: "15M",
      candles: structuralCandles(),
      tickSize: 0.1,
    });

    expect(levels.short).toMatchObject({
      price: 110,
      sourceKind: "STRUCTURE",
      sourceObjectId: "structure-reaction:UPPER:110",
    });
    expect(levels.long).toMatchObject({
      price: 92,
      score: 100,
      confirmedReactions: 4,
      sourceKind: "TRENDLINE",
      sourceObjectId: "trendline:15M:long-strong",
    });
  });

  it("passes timeframe-aware Base Points and drawing input into the trendline runtime", () => {
    runtime.analyze.mockReturnValue(output([]));
    runtime.analyze.mockClear();

    analyzeTimeframeReactionLevels({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles: structuralCandles(),
      tickSize: 0.1,
    });
    expect(runtime.analyze).toHaveBeenLastCalledWith({
      input: expect.objectContaining({
        timeframe: "1H",
        drawingInput: "WICK",
        settings: { hlLength: 8 },
        candles: expect.arrayContaining([
          expect.objectContaining({ high: 110, low: 98 }),
        ]),
      }),
    });

    analyzeTimeframeReactionLevels({
      symbol: "BTCUSDT",
      timeframe: "4H",
      candles: structuralCandles(),
      tickSize: 0.1,
      analysisType: "enhanced",
      drawingInput: "BODY",
    });
    expect(runtime.analyze).toHaveBeenLastCalledWith({
      input: expect.objectContaining({
        timeframe: "4H",
        drawingInput: "BODY",
        settings: { hlLength: 3 },
        candles: expect.arrayContaining([
          expect.objectContaining({ high: 100, low: 100 }),
        ]),
      }),
    });
  });

  it("keeps the legacy selector call valid without inventing a candle cutoff", () => {
    const levels = selectTimeframeReactionLevels(output([
      line("short", "UPPER", 5_000, 78),
    ]), 4_900, 0.1);

    expect(levels.short).toMatchObject({
      sourceKind: "TRENDLINE",
      sourceObjectId: "trendline:15M:short",
    });
    expect(levels.short).not.toHaveProperty("asOfCloseTime");
  });

  it("does not publish weak, unconfirmed, crossed, or directionally invalid levels", () => {
    const levels = selectTimeframeReactionLevels(output([
      line("weak-short", "UPPER", 5_000, 59),
      line("unconfirmed-long", "LOWER", 4_800, 90, 0),
      line("upper-below-price", "UPPER", 4_700, 95),
      line("lower-above-price", "LOWER", 5_100, 95),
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
