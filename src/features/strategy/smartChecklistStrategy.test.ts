import { afterEach, describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { createMarketSeriesKey, marketDataStore } from "@/features/market/market-data-store";
import {
  FOUR_TAB_STRATEGY_FACTS,
  fourTabStrategyFacts,
  fourTabStrategySnapshotIds,
  strategyScriptCompatibleWithFourTabFacts,
} from "./fourTabStrategyFacts";
import { evaluateStrategyScript, type StrategyScript } from "./strategyScript";
import {
  evaluateFourTabStrategyScript,
  matchingClosedMarketClose,
  resetFourTabStrategyFactHistory,
} from "./smartChecklistStrategy";

function cluster(id: string, low: number, high: number): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [],
    independentSourceCount: 2,
    strengthScore: 0.8,
  };
}

function snapshot(overrides: Partial<FourTabAnalysisSnapshot> = {}): FourTabAnalysisSnapshot {
  return {
    snapshotId: "four-tab-snapshot",
    symbol: "BTC/USDT",
    primaryTimeframe: "4H",
    asOfCloseTime: 1_000,
    engineSnapshotIds: { STRUCTURE: "structure-1", AUTO_FIB: "fib-1" },
    dataCoverage: {
      availableTimeframes: ["1H", "4H", "1D"],
      missingTimeframes: [],
      sourceCutoffs: { "1H": 900, "4H": 1_000, "1D": 800 },
      mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: false },
      label: "ĐẦY ĐỦ",
    },
    directionStructure: {
      label: "Bullish",
      direction: "BULLISH",
      reason: "BOS confirmed",
      latestEvent: "BOS_CONFIRMED",
    },
    priceMap: {
      checkpoint: cluster("entry", 100, 101),
      targetX: cluster("target", 110, 111),
      invalidation: cluster("stop", 95, 96),
      obstacleCount: 0,
    },
    participationLiquidity: {
      label: "STRONG",
      reason: "volume confirms",
      partial: false,
      breakoutQuality: "HIGH",
    },
    decisionScenario: {
      state: "CONFIRMED",
      direction: "BULLISH",
      confidence: "Khá",
    },
    ...overrides,
  };
}

function script(fact: string = FOUR_TAB_STRATEGY_FACTS.scenarioDirection): StrategyScript {
  return {
    version: 1,
    id: "saved-four-tab",
    name: "Saved Four-Tab",
    mode: "ALL",
    entrySide: "LONG",
    timeframePolicy: "PRIMARY",
    conditions: [{ id: "condition", label: "Bullish", fact, operator: "EQ", value: "BULLISH", required: true }],
  };
}

afterEach(() => {
  marketDataStore.reset();
  resetFourTabStrategyFactHistory();
});

describe("Smart Checklist Strategy parity", () => {
  it("uses the exact same evaluator, facts and provenance as a direct Four-Tab evaluation", () => {
    const current = snapshot();
    const saved = script();
    const direct = evaluateStrategyScript(
      saved,
      fourTabStrategyFacts(current, 103),
      {
        symbol: current.symbol,
        timeframe: current.primaryTimeframe,
        candleCutoff: current.asOfCloseTime,
        snapshotIds: fourTabStrategySnapshotIds(current),
      },
    );
    const checklist = evaluateFourTabStrategyScript(saved, current, 103);

    expect(checklist.ready).toBe(true);
    expect(checklist.evaluationId).toBe(direct.evaluationId);
    expect(checklist.scriptHash).toBe(direct.scriptHash);
    expect(checklist.factsHash).toBe(direct.factsHash);
    expect(checklist.context).toEqual(direct.context);
  });

  it("retains bounded prior Four-Tab facts for candles-ago conditions and includes historical provenance", () => {
    const temporal: StrategyScript = {
      version: 1,
      id: "four-tab-sequence",
      name: "Four-Tab sequence",
      mode: "ALL",
      entrySide: "BOTH",
      timeframePolicy: "PRIMARY",
      conditions: [
        { id: "past", label: "Bullish two candles ago", fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection, operator: "EQ", value: "BULLISH", candlesAgo: 2, required: true },
        { id: "now", label: "Bearish now", fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection, operator: "EQ", value: "BEARISH", required: true },
      ],
    };
    const first = snapshot({ snapshotId: "snap-1000", asOfCloseTime: 1_000 });
    const second = snapshot({ snapshotId: "snap-2000", asOfCloseTime: 2_000 });
    const third = snapshot({
      snapshotId: "snap-3000",
      asOfCloseTime: 3_000,
      decisionScenario: { state: "CONFIRMED", direction: "BEARISH", confidence: "Khá" },
    });

    expect(evaluateFourTabStrategyScript(temporal, first, 101).items[0].state).toBe("UNKNOWN");
    expect(evaluateFourTabStrategyScript(temporal, second, 102).items[0].state).toBe("UNKNOWN");
    const result = evaluateFourTabStrategyScript(temporal, third, 99);

    expect(result.ready).toBe(true);
    expect(result.items.map((item) => item.actual)).toEqual(["BULLISH", "BEARISH"]);
    expect(result.context.snapshotIds).toContain("snap-1000");
    expect(result.context.snapshotIds).toContain("snap-3000");
  });

  it("does not let a duplicate evaluation at the current cutoff become its own history", () => {
    const temporal: StrategyScript = {
      ...script(),
      id: "one-back",
      conditions: [{
        id: "past",
        label: "Previous bullish",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
        operator: "EQ",
        value: "BULLISH",
        candlesAgo: 1,
        required: true,
      }],
    };
    const current = snapshot({ snapshotId: "same-cutoff", asOfCloseTime: 1_000 });

    expect(evaluateFourTabStrategyScript(temporal, current, 101).items[0].state).toBe("UNKNOWN");
    expect(evaluateFourTabStrategyScript(temporal, current, 101).items[0].state).toBe("UNKNOWN");
  });

  it("rejects Scanner-only facts from the Smart Checklist Four-Tab domain", () => {
    expect(strategyScriptCompatibleWithFourTabFacts(script("scanner.priceAboveSma"))).toBe(false);
    expect(() => evaluateFourTabStrategyScript(script("scanner.priceAboveSma"), snapshot(), 103)).toThrow(/outside the protected Four-Tab domain/);
  });

  it("reads only the exact closed primary candle used by the Four-Tab cutoff", () => {
    const key = createMarketSeriesKey("BTCUSDT", "4h");
    marketDataStore.mergeClosed(key, [
      { openTime: 1, closeTime: 999, open: 100, high: 105, low: 99, close: 102, volume: 10, isClosed: true },
      { openTime: 2, closeTime: 1_000, open: 102, high: 106, low: 101, close: 103, volume: 11, isClosed: true },
    ]);

    expect(matchingClosedMarketClose(snapshot())).toBe(103);
    expect(matchingClosedMarketClose(snapshot({ asOfCloseTime: 1_001 }))).toBeUndefined();
  });

  it("never substitutes a forming candle for the required closed cutoff", () => {
    const key = createMarketSeriesKey("BTCUSDT", "4h");
    marketDataStore.mergeClosed(key, [
      { openTime: 1, closeTime: 999, open: 100, high: 105, low: 99, close: 102, volume: 10, isClosed: true },
    ]);
    marketDataStore.setRunning(key, {
      openTime: 2,
      closeTime: 1_000,
      open: 102,
      high: 108,
      low: 101,
      close: 107,
      volume: 12,
      isClosed: false,
    });

    expect(matchingClosedMarketClose(snapshot())).toBeUndefined();
  });
});