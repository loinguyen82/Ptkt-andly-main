import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import {
  FOUR_TAB_STRATEGY_FACTS,
  fourTabStrategyFacts,
  fourTabStrategySnapshotIds,
} from "./fourTabStrategyFacts";
import {
  buildProtectedHistoricalFactFrames,
  strategyHistoryThroughCutoff,
} from "./historicalFactFrames";

function cluster(
  id: string,
  low: number,
  high: number,
  engineId = "AUTO_TRENDLINE",
  snapshotId = "trendline:1",
): LevelCluster {
  return {
    id,
    zone: { low, high },
    independentSourceCount: 2,
    strengthScore: 0.8,
    members: [
      {
        id: `${id}:a`,
        engineId,
        snapshotId,
        zone: { low, high },
        strength: 0.8,
        independenceKey: `${id}:a`,
        label: id,
      },
      {
        id: `${id}:b`,
        engineId: "ICHIMOKU",
        snapshotId: "ichimoku:1",
        zone: { low, high },
        strength: 0.6,
        independenceKey: `${id}:b`,
        label: id,
      },
    ],
  };
}

function snapshot(): FourTabAnalysisSnapshot {
  return {
    snapshotId: "four-tab:1",
    symbol: "BTCUSDT",
    primaryTimeframe: "1H",
    asOfCloseTime: 7_200_000,
    engineSnapshotIds: {
      AUTO_TRENDLINE: "trendline:1",
      AUTO_FIB: "fib:1",
      PIVOT: "pivot:1",
      ICHIMOKU: "ichimoku:1",
    },
    retainedEngineSnapshotIds: {
      AUTO_FIB: ["fib:0", "fib:1"],
    },
    evidenceGroupCount: 5,
    dataCoverage: {
      availableTimeframes: ["15M", "1H", "4H"],
      missingTimeframes: [],
      sourceCutoffs: { "15M": 7_200_000, "1H": 7_200_000, "4H": 7_200_000 },
      mtfContext: {
        lowerTiming: "AVAILABLE",
        higherRegime: "AVAILABLE",
        counterTrend: false,
      },
      label: "ĐẦY ĐỦ",
    },
    directionStructure: {
      label: "Bullish",
      direction: "BULLISH",
      reason: "BOS đã xác nhận",
      latestEvent: "BOS_CONFIRMED",
    },
    priceMap: {
      checkpoint: cluster("checkpoint", 99, 101),
      targetX: cluster("target", 109, 111),
      invalidation: cluster("invalidation", 94, 96),
      obstacleCount: 1,
    },
    participationLiquidity: {
      label: "STRONG",
      reason: "Volume xác nhận",
      partial: false,
      sweepCount: 2,
      breakoutQuality: "HIGH",
    },
    decisionScenario: {
      state: "CONFIRMED",
      direction: "BULLISH",
      confidence: "Cao",
    },
  };
}

function candle(index: number, closed = true): Candle {
  const duration = 3_600_000;
  const openTime = index * duration;
  const price = 100 + index;
  return {
    openTime,
    closeTime: openTime + duration - 1,
    open: price,
    high: price + 2,
    low: price - 2,
    close: price + 1,
    volume: 100 + index,
    closed,
  };
}

describe("protected historical strategy facts", () => {
  it("maps a resolved Four-Tab snapshot into stable scalar strategy facts", () => {
    const facts = fourTabStrategyFacts(snapshot(), 100);

    expect(facts[FOUR_TAB_STRATEGY_FACTS.symbol]).toBe("BTCUSDT");
    expect(facts[FOUR_TAB_STRATEGY_FACTS.structureDirection]).toBe("BULLISH");
    expect(facts[FOUR_TAB_STRATEGY_FACTS.scenarioConfidenceRank]).toBe(4);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.routeActionable]).toBe(true);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.checkpointPrice]).toBe(100);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.checkpointIndependentSources]).toBe(2);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.targetXDistancePercent]).toBeCloseTo(10);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.invalidationDistancePercent]).toBeCloseTo(-5);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.mtfLowerAvailable]).toBe(true);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.mtfHigherAvailable]).toBe(true);
    expect(facts[FOUR_TAB_STRATEGY_FACTS.mtfCounterTrend]).toBe(false);
  });

  it("collects deterministic Four-Tab and engine snapshot provenance without duplicates", () => {
    expect(fourTabStrategySnapshotIds(snapshot())).toEqual([
      "fib:0",
      "fib:1",
      "four-tab:1",
      "ichimoku:1",
      "pivot:1",
      "trendline:1",
    ]);
  });

  it("slices every timeframe at the same closed-candle cutoff and excludes forming/future bars", () => {
    const oneHour = [candle(1), candle(2), candle(3), candle(4, false)];
    const fourHour = [candle(1), candle(2), candle(3)];
    const cutoff = candle(2).closeTime;
    const sliced = strategyHistoryThroughCutoff({ "1H": oneHour, "4H": fourHour }, cutoff);

    expect(sliced["1H"].map((item) => item.closeTime)).toEqual([candle(1).closeTime, cutoff]);
    expect(sliced["4H"].map((item) => item.closeTime)).toEqual([candle(1).closeTime, cutoff]);
    expect(Object.values(sliced).flat().every((item) => item.closed && item.closeTime <= cutoff)).toBe(true);
  });

  it("fails closed when protected/MTF history is not sufficient", () => {
    const primary = [candle(1), candle(2), candle(3)];
    const result = buildProtectedHistoricalFactFrames({
      symbol: "BTCUSDT",
      timeframe: "1H",
      tickSize: 0.1,
      seriesByTimeframe: { "1H": primary },
    });

    expect(result.bars).toHaveLength(primary.length);
    expect(result.frames).toEqual([]);
    expect(result.snapshots).toEqual([]);
    expect(result.diagnostics.primaryClosedBars).toBe(primary.length);
    expect(result.diagnostics.candidateCutoffs).toBe(primary.length);
    expect(
      result.diagnostics.skippedUnavailable
      + result.diagnostics.skippedProtectedIncomplete
      + result.diagnostics.skippedMtfIncomplete,
    ).toBe(primary.length);
  });

  it("rejects closed histories whose close times are not strictly increasing", () => {
    const first = candle(1);
    const second = { ...candle(2), closeTime: first.closeTime };
    expect(() => buildProtectedHistoricalFactFrames({
      symbol: "BTCUSDT",
      timeframe: "1H",
      tickSize: 0.1,
      seriesByTimeframe: { "1H": [first, second] },
    })).toThrow("strictly ordered by closeTime");
  });
});
