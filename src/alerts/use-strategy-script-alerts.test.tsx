// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { createMarketSeriesKey, marketDataStore } from "@/features/market/market-data-store";
import { FOUR_TAB_STRATEGY_FACTS } from "@/features/strategy/fourTabStrategyFacts";
import { evaluateFourTabStrategyScript } from "@/features/strategy/smartChecklistStrategy";
import type { StrategyScript } from "@/features/strategy/strategyScript";
import { armStrategyScriptAlert } from "./strategy-script-alert";
import { useStrategyScriptAlerts } from "./use-strategy-script-alerts";

function cluster(id: string, low: number, high: number): LevelCluster {
  return { id, zone: { low, high }, members: [], independentSourceCount: 2, strengthScore: 0.8 };
}

function snapshot(cutoff: number, direction: "BULLISH" | "BEARISH"): FourTabAnalysisSnapshot {
  return {
    snapshotId: `snapshot-${cutoff}`,
    symbol: "BTC/USDT",
    primaryTimeframe: "4H",
    asOfCloseTime: cutoff,
    engineSnapshotIds: { STRUCTURE: `structure-${cutoff}`, AUTO_FIB: `fib-${cutoff}` },
    dataCoverage: {
      availableTimeframes: ["1H", "4H", "1D"], missingTimeframes: [],
      sourceCutoffs: { "1H": cutoff - 100, "4H": cutoff, "1D": cutoff - 200 },
      mtfContext: { lowerTiming: "AVAILABLE", higherRegime: "AVAILABLE", counterTrend: false },
      label: "ĐẦY ĐỦ",
    },
    directionStructure: { label: direction, direction, reason: "structure", latestEvent: "BOS_CONFIRMED" },
    priceMap: {
      checkpoint: cluster("entry", 100, 101), targetX: cluster("target", 110, 111),
      invalidation: cluster("stop", 95, 96), obstacleCount: 0,
    },
    participationLiquidity: { label: "STRONG", reason: "volume", partial: false, breakoutQuality: "HIGH" },
    decisionScenario: { state: "CONFIRMED", direction, confidence: "Khá" },
  };
}

const script: StrategyScript = {
  version: 1,
  id: "saved-bullish-alert",
  name: "Bullish alert",
  mode: "ALL",
  entrySide: "LONG",
  timeframePolicy: "PRIMARY",
  conditions: [{
    id: "bullish",
    label: "Bullish scenario",
    fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
    operator: "EQ",
    value: "BULLISH",
    required: true,
  }],
};

function seedClosed(cutoff: number, close: number) {
  marketDataStore.mergeClosed(createMarketSeriesKey("BTCUSDT", "4h"), [{
    openTime: cutoff - 100,
    closeTime: cutoff,
    open: close - 1,
    high: close + 1,
    low: close - 2,
    close,
    volume: 10,
    isClosed: true,
  }]);
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  marketDataStore.reset();
});

describe("useStrategyScriptAlerts", () => {
  it("emits one rising-edge event from the exact closed primary candle", async () => {
    const baselineSnapshot = snapshot(1_000, "BEARISH");
    seedClosed(1_000, 100);
    const baseline = evaluateFourTabStrategyScript(script, baselineSnapshot, 100);
    expect(baseline.ready).toBe(false);
    armStrategyScriptAlert(script, baselineSnapshot, baseline);

    const { result, rerender } = renderHook(
      ({ current }) => useStrategyScriptAlerts(current),
      { initialProps: { current: baselineSnapshot as FourTabAnalysisSnapshot | null } },
    );
    expect(result.current).toEqual([]);

    const readySnapshot = snapshot(2_000, "BULLISH");
    act(() => seedClosed(2_000, 103));
    rerender({ current: readySnapshot });

    await waitFor(() => expect(result.current).toHaveLength(1));
    const direct = evaluateFourTabStrategyScript(script, readySnapshot, 103);
    expect(result.current[0]).toMatchObject({
      source: "STRATEGY_SCRIPT",
      scriptId: script.id,
      candleCutoff: 2_000,
      scriptHash: direct.scriptHash,
      factsHash: direct.factsHash,
      evaluationId: direct.evaluationId,
    });
    expect(result.current[0].snapshotIds).toEqual(direct.context.snapshotIds);

    rerender({ current: readySnapshot });
    await act(async () => Promise.resolve());
    expect(result.current).toHaveLength(1);
  });

  it("does not emit or advance from a live/adjacent candle when the exact cutoff is missing", async () => {
    const baselineSnapshot = snapshot(1_000, "BEARISH");
    seedClosed(1_000, 100);
    const baseline = evaluateFourTabStrategyScript(script, baselineSnapshot, 100);
    armStrategyScriptAlert(script, baselineSnapshot, baseline);

    const readySnapshot = snapshot(2_000, "BULLISH");
    // Only an adjacent closed candle exists. The alert consumer must not use it.
    seedClosed(1_999, 103);
    const { result } = renderHook(() => useStrategyScriptAlerts(readySnapshot));

    await act(async () => Promise.resolve());
    expect(result.current).toEqual([]);
  });
});
