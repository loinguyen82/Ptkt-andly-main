import { afterEach, describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { FOUR_TAB_STRATEGY_FACTS } from "@/features/strategy/fourTabStrategyFacts";
import {
  evaluateFourTabStrategyScript,
  resetFourTabStrategyFactHistory,
} from "@/features/strategy/smartChecklistStrategy";
import type { StrategyScript } from "@/features/strategy/strategyScript";
import {
  armStrategyScriptAlert,
  disarmStrategyScriptAlert,
  evaluateArmedStrategyScriptAlert,
  loadArmedStrategyScriptAlerts,
  loadStrategyScriptAlertRuntimeStates,
  strategyScriptAlertMatchState,
} from "./strategy-script-alert";

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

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
    snapshotId: "four-tab-snapshot-1000",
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
      sweepCount: 0,
    },
    decisionScenario: {
      state: "CONFIRMED",
      direction: "BULLISH",
      confidence: "Khá",
    },
    ...overrides,
  };
}

function directionScript(): StrategyScript {
  return {
    version: 1,
    id: "saved-four-tab",
    name: "Saved Four-Tab",
    mode: "ALL",
    entrySide: "LONG",
    timeframePolicy: "PRIMARY",
    conditions: [{
      id: "direction",
      label: "Bullish",
      fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
      operator: "EQ",
      value: "BULLISH",
      required: true,
    }],
  };
}

function sweepScript(): StrategyScript {
  return {
    version: 1,
    id: "saved-sweep",
    name: "Sweep ready",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [{
      id: "sweep",
      label: "Sweep count",
      fact: FOUR_TAB_STRATEGY_FACTS.participationSweepCount,
      operator: "GTE",
      value: 1,
      required: true,
    }],
  };
}

function temporalScript(): StrategyScript {
  return {
    version: 1,
    id: "saved-temporal",
    name: "Past bullish then sweep",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [
      {
        id: "past-direction",
        label: "Bullish two candles ago",
        fact: FOUR_TAB_STRATEGY_FACTS.scenarioDirection,
        operator: "EQ",
        value: "BULLISH",
        candlesAgo: 2,
        required: true,
      },
      {
        id: "sweep",
        label: "Sweep now",
        fact: FOUR_TAB_STRATEGY_FACTS.participationSweepCount,
        operator: "GTE",
        value: 1,
        required: true,
      },
    ],
  };
}

function atCutoff(cutoff: number, overrides: Partial<FourTabAnalysisSnapshot> = {}): FourTabAnalysisSnapshot {
  return snapshot({
    snapshotId: `four-tab-snapshot-${cutoff}`,
    asOfCloseTime: cutoff,
    engineSnapshotIds: { STRUCTURE: `structure-${cutoff}`, AUTO_FIB: `fib-${cutoff}` },
    ...overrides,
  });
}

afterEach(() => resetFourTabStrategyFactHistory());

describe("saved Strategy Script alerts", () => {
  it("stores an immutable script snapshot and baseline state when armed", () => {
    const storage = new MemoryStorage();
    const current = snapshot();
    const script = directionScript();
    const baseline = evaluateFourTabStrategyScript(script, current, 103);
    const armed = armStrategyScriptAlert(script, current, baseline, storage);

    script.conditions[0].value = "BEARISH";
    const loaded = loadArmedStrategyScriptAlerts(storage);
    const states = loadStrategyScriptAlertRuntimeStates(storage);

    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(armed.id);
    expect(loaded[0].script.conditions[0].value).toBe("BULLISH");
    expect(loaded[0].scriptHash).toBe(baseline.scriptHash);
    expect(states).toEqual([expect.objectContaining({
      alertId: armed.id,
      matchState: "READY",
      lastEvaluationId: baseline.evaluationId,
      lastCandleCutoff: 1_000,
    })]);
  });

  it("emits only on a later NOT_READY to READY edge and preserves shared-kernel provenance", () => {
    const storage = new MemoryStorage();
    const script = directionScript();
    const baselineSnapshot = snapshot();
    const baseline = evaluateFourTabStrategyScript(script, baselineSnapshot, 103);
    const armed = armStrategyScriptAlert(script, baselineSnapshot, baseline, storage);
    let previous = loadStrategyScriptAlertRuntimeStates(storage)[0];

    const stillReadySnapshot = atCutoff(2_000);
    const stillReady = evaluateArmedStrategyScriptAlert(armed, stillReadySnapshot, 104, previous);
    expect(stillReady.matchState).toBe("READY");
    expect(stillReady.event).toBeUndefined();
    previous = stillReady.nextState;

    const bearishSnapshot = atCutoff(3_000, {
      decisionScenario: { state: "CONFIRMED", direction: "BEARISH", confidence: "Khá" },
    });
    const bearish = evaluateArmedStrategyScriptAlert(armed, bearishSnapshot, 102, previous);
    expect(bearish.matchState).toBe("NOT_READY");
    expect(bearish.event).toBeUndefined();
    previous = bearish.nextState;

    const readySnapshot = atCutoff(4_000);
    const ready = evaluateArmedStrategyScriptAlert(armed, readySnapshot, 105, previous);
    const direct = evaluateFourTabStrategyScript(armed.script, readySnapshot, 105);

    expect(ready.event).toMatchObject({
      source: "STRATEGY_SCRIPT",
      armedAlertId: armed.id,
      scriptHash: direct.scriptHash,
      factsHash: direct.factsHash,
      evaluationId: direct.evaluationId,
      candleCutoff: 4_000,
    });
    expect(ready.event?.snapshotIds).toEqual(direct.context.snapshotIds);

    const duplicate = evaluateArmedStrategyScriptAlert(armed, readySnapshot, 105, ready.nextState);
    expect(duplicate.event).toBeUndefined();
  });

  it("keeps UNKNOWN fail-closed and can trigger when a later exact evaluation becomes ready", () => {
    const storage = new MemoryStorage();
    const script = sweepScript();
    const baselineSnapshot = snapshot();
    const baseline = evaluateFourTabStrategyScript(script, baselineSnapshot, 103);
    expect(strategyScriptAlertMatchState(baseline)).toBe("NOT_READY");
    const armed = armStrategyScriptAlert(script, baselineSnapshot, baseline, storage);
    let previous = loadStrategyScriptAlertRuntimeStates(storage)[0];

    const unknownSnapshot = atCutoff(2_000, {
      participationLiquidity: {
        label: "STRONG",
        reason: "volume partial",
        partial: true,
        breakoutQuality: "HIGH",
      },
    });
    const unknown = evaluateArmedStrategyScriptAlert(armed, unknownSnapshot, 104, previous);
    expect(unknown.matchState).toBe("UNKNOWN");
    expect(unknown.event).toBeUndefined();
    previous = unknown.nextState;

    const readySnapshot = atCutoff(3_000, {
      participationLiquidity: {
        label: "STRONG",
        reason: "sweep confirmed",
        partial: false,
        breakoutQuality: "HIGH",
        sweepCount: 2,
      },
    });
    const ready = evaluateArmedStrategyScriptAlert(armed, readySnapshot, 105, previous);
    expect(ready.matchState).toBe("READY");
    expect(ready.event?.candleCutoff).toBe(3_000);
  });

  it("uses the same bounded Four-Tab history for temporal alerts and carries past snapshot provenance", () => {
    const storage = new MemoryStorage();
    const script = temporalScript();
    const baselineSnapshot = atCutoff(1_000);
    const baseline = evaluateFourTabStrategyScript(script, baselineSnapshot, 101);
    expect(strategyScriptAlertMatchState(baseline)).toBe("UNKNOWN");
    const armed = armStrategyScriptAlert(script, baselineSnapshot, baseline, storage);
    let previous = loadStrategyScriptAlertRuntimeStates(storage)[0];

    const second = evaluateArmedStrategyScriptAlert(armed, atCutoff(2_000), 102, previous);
    expect(second.matchState).toBe("UNKNOWN");
    expect(second.event).toBeUndefined();
    previous = second.nextState;

    const readySnapshot = atCutoff(3_000, {
      participationLiquidity: {
        label: "STRONG",
        reason: "sweep confirmed",
        partial: false,
        breakoutQuality: "HIGH",
        sweepCount: 2,
      },
    });
    const ready = evaluateArmedStrategyScriptAlert(armed, readySnapshot, 103, previous);

    expect(ready.matchState).toBe("READY");
    expect(ready.event?.candleCutoff).toBe(3_000);
    expect(ready.event?.snapshotIds).toContain("four-tab-snapshot-1000");
    expect(ready.event?.snapshotIds).toContain("four-tab-snapshot-3000");
  });

  it("disarms both the immutable definition and its runtime edge state", () => {
    const storage = new MemoryStorage();
    const current = snapshot();
    const script = directionScript();
    const baseline = evaluateFourTabStrategyScript(script, current, 103);
    const armed = armStrategyScriptAlert(script, current, baseline, storage);

    expect(disarmStrategyScriptAlert(armed.id, storage)).toBe(true);
    expect(loadArmedStrategyScriptAlerts(storage)).toEqual([]);
    expect(loadStrategyScriptAlertRuntimeStates(storage)).toEqual([]);
  });
});