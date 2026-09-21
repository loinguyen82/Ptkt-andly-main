import { describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import type { HistoricalFactFrameBuild } from "./historicalFactFrames";
import { runLeveragedLadderStrategyTester } from "./leveragedLadderStrategyTester";
import type { StrategyScript } from "./strategyScript";
import type { StrategyFactFrame, StrategyReplayBar } from "./strategyTester";

const bars: StrategyReplayBar[] = [
  { openTime: 1_000, closeTime: 1_999, open: 100, high: 101, low: 99.5, close: 100 },
  { openTime: 2_000, closeTime: 2_999, open: 100, high: 106, low: 97, close: 105 },
  { openTime: 3_000, closeTime: 3_999, open: 105, high: 106, low: 104, close: 105 },
];

function cluster(id: string, low: number, high = low): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [{
      id: `${id}-member`,
      engineId: "TEST_ENGINE",
      snapshotId: `${id}-snapshot`,
      zone: { low, high },
      strength: 0.6,
      independenceKey: `${id}-independent`,
      label: id,
    }],
    independentSourceCount: 1,
    strengthScore: 0.6,
  };
}

function snapshot(cutoff: number, id: string): FourTabAnalysisSnapshot {
  const checkpoint = cluster(`${id}-checkpoint`, 98, 99);
  const invalidation = cluster(`${id}-invalidation`, 94, 95);
  const targetX = cluster(`${id}-target-x`, 105, 106);
  return {
    snapshotId: id,
    symbol: "XAUUSDT",
    primaryTimeframe: "15M",
    asOfCloseTime: cutoff,
    engineSnapshotIds: {},
    directionStructure: {
      label: "Tăng",
      direction: "BULLISH",
      reason: "HH/HL",
    },
    priceMap: { checkpoint, targetX, invalidation },
    participationLiquidity: {
      label: "Đủ",
      reason: "test",
      partial: false,
    },
    decisionScenario: {
      state: "CONFIRMED",
      direction: "BULLISH",
      confidence: "Khá",
      targetX,
      invalidation,
    },
  };
}

const entryScript: StrategyScript = {
  version: 1,
  id: "entry",
  name: "entry",
  mode: "ALL",
  entrySide: "LONG",
  timeframePolicy: "PRIMARY",
  conditions: [{
    id: "enter",
    label: "Enter",
    fact: "enter",
    operator: "EQ",
    value: true,
    required: true,
  }],
};

function historical(entryCutoffs: readonly number[]): HistoricalFactFrameBuild {
  const frames: StrategyFactFrame[] = bars.map((bar) => ({
    candleCutoff: bar.closeTime,
    facts: { enter: entryCutoffs.includes(bar.closeTime) },
    snapshotIds: [`snapshot-${bar.closeTime}`],
  }));
  const snapshots = bars.map((bar) => snapshot(bar.closeTime, `snapshot-${bar.closeTime}`));
  return {
    bars,
    frames,
    snapshots,
    diagnostics: {
      primaryClosedBars: bars.length,
      candidateCutoffs: bars.length,
      emittedFrames: frames.length,
      skippedUnavailable: 0,
      skippedProtectedIncomplete: 0,
      skippedMtfIncomplete: 0,
    },
  };
}

describe("leveraged ladder strategy tester", () => {
  it("uses the existing Strategy Script signal cutoff and Four-Tab route to create a paper ladder", () => {
    const result = runLeveragedLadderStrategyTester({
      symbol: "XAUUSDT",
      timeframe: "15M",
      entryScript,
      initialEquity: 20,
      marginMode: "ISOLATED",
      leverage: 5,
      totalMarginFraction: 0.6,
      layerFractions: [0.5, 0.5],
      targetFractions: [1],
    }, historical([1_999]));

    expect(result.evaluatedCutoffs).toBe(3);
    expect(result.readySignals).toBe(1);
    expect(result.actionablePlans).toBe(1);
    expect(result.replay.armedPlans).toBe(1);
    expect(result.replay.trades).toHaveLength(2);
    expect(result.replay.endingEquity).toBeGreaterThan(20);
  });

  it("preserves no-lookahead by reporting but not arming a ready signal on the final closed candle", () => {
    const result = runLeveragedLadderStrategyTester({
      symbol: "XAUUSDT",
      timeframe: "15M",
      entryScript,
      initialEquity: 20,
      marginMode: "ISOLATED",
      leverage: 5,
      totalMarginFraction: 0.6,
      layerFractions: [1],
      targetFractions: [1],
    }, historical([3_999]));

    expect(result.readySignals).toBe(1);
    expect(result.actionablePlans).toBe(1);
    expect(result.replay.armedPlans).toBe(0);
    expect(result.replay.skippedPlansWithoutNextBar).toBe(1);
    expect(result.replay.trades).toHaveLength(0);
  });

  it("fails closed when historical fact frames and Four-Tab snapshots are not cutoff-aligned", () => {
    const data = historical([1_999]);
    const misaligned: HistoricalFactFrameBuild = {
      ...data,
      snapshots: [snapshot(2_999, "wrong"), ...data.snapshots.slice(1)],
    };

    expect(() => runLeveragedLadderStrategyTester({
      symbol: "XAUUSDT",
      timeframe: "15M",
      entryScript,
      initialEquity: 20,
      marginMode: "ISOLATED",
      leverage: 5,
      totalMarginFraction: 0.6,
      layerFractions: [1],
      targetFractions: [1],
    }, misaligned)).toThrow(/snapshot cutoff mismatch/);
  });
});
