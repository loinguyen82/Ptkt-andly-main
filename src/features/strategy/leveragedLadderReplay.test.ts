import { describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import {
  leveragedLadderPlanFromFourTabSnapshot,
  runLeveragedLadderReplay,
  type LeveragedLadderPlan,
  type LeveragedLadderReplayConfig,
} from "./leveragedLadderReplay";
import type { StrategyReplayBar } from "./strategyTester";

const baseConfig: LeveragedLadderReplayConfig = {
  symbol: "XAUUSDT",
  initialEquity: 20,
  marginMode: "ISOLATED",
  leverage: 5,
  totalMarginFraction: 0.6,
  layerFractions: [0.5, 0.5],
  targetFractions: [1],
};

const bars: StrategyReplayBar[] = [
  { openTime: 1_000, closeTime: 1_999, open: 100, high: 101, low: 99.5, close: 100 },
  { openTime: 2_000, closeTime: 2_999, open: 100, high: 106, low: 97, close: 105 },
  { openTime: 3_000, closeTime: 3_999, open: 105, high: 106, low: 104, close: 105 },
];

const longPlan: LeveragedLadderPlan = {
  id: "long-plan",
  signalCutoff: 1_999,
  direction: "LONG",
  checkpoint: { low: 98, high: 99 },
  invalidationPrice: 95,
  targetPrices: [105],
};

function cluster(id: string, low: number, high = low): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [{
      id: `${id}-member`,
      engineId: "TEST_ENGINE",
      snapshotId: "test-engine-snapshot",
      zone: { low, high },
      strength: 0.6,
      independenceKey: `${id}-independent`,
      label: id,
    }],
    independentSourceCount: 1,
    strengthScore: 0.6,
  };
}

describe("leveraged ladder replay", () => {
  it("arms only after the closed-candle signal and replays layered LIMIT fills through the Futures Demo engine", () => {
    const result = runLeveragedLadderReplay(baseConfig, bars, [longPlan]);

    expect(result.armedPlans).toBe(1);
    expect(result.completedPlans).toBe(1);
    expect(result.trades).toHaveLength(2);
    expect(result.trades.every(({ planId }) => planId === longPlan.id)).toBe(true);
    expect(result.trades.every(({ trade }) => trade.reason === "TAKE_PROFIT")).toBe(true);
    expect(result.trades.map(({ trade }) => trade.entryPrice).sort((a, b) => a - b)).toEqual([98, 99]);
    expect(result.endingEquity).toBeGreaterThan(baseConfig.initialEquity);
    expect(result.account.positions).toHaveLength(0);
    expect(result.account.openOrders).toHaveLength(0);
  });

  it("uses an adverse-first intrabar path so a same-bar ladder fill cannot skip a crossed stop", () => {
    const stopBar: StrategyReplayBar[] = [
      bars[0],
      { openTime: 2_000, closeTime: 2_999, open: 100, high: 106, low: 94, close: 104 },
    ];
    const result = runLeveragedLadderReplay(baseConfig, stopBar, [longPlan]);

    expect(result.trades).toHaveLength(2);
    expect(result.trades.every(({ trade }) => trade.reason === "STOP_LOSS")).toBe(true);
    expect(result.trades.every(({ trade }) => trade.exitPrice === 94)).toBe(true);
    expect(result.endingEquity).toBeLessThan(baseConfig.initialEquity);
    expect(result.account.positions).toHaveLength(0);
    expect(result.account.openOrders).toHaveLength(0);
  });

  it("never creates a plan from the final closed candle when no next-bar open exists", () => {
    const finalPlan: LeveragedLadderPlan = { ...longPlan, id: "final", signalCutoff: 3_999 };
    const result = runLeveragedLadderReplay(baseConfig, bars, [finalPlan]);

    expect(result.armedPlans).toBe(0);
    expect(result.skippedPlansWithoutNextBar).toBe(1);
    expect(result.trades).toHaveLength(0);
    expect(result.endingEquity).toBe(baseConfig.initialEquity);
  });

  it("does not overlap a second plan while an earlier ladder still owns pending orders", () => {
    const quietBars: StrategyReplayBar[] = [
      bars[0],
      { openTime: 2_000, closeTime: 2_999, open: 101, high: 102, low: 100, close: 101 },
      { openTime: 3_000, closeTime: 3_999, open: 101, high: 102, low: 100, close: 101 },
    ];
    const secondPlan: LeveragedLadderPlan = {
      ...longPlan,
      id: "second-plan",
      signalCutoff: 2_999,
    };
    const result = runLeveragedLadderReplay(baseConfig, quietBars, [longPlan, secondPlan]);

    expect(result.armedPlans).toBe(1);
    expect(result.skippedPlansWhileActive).toBe(1);
    expect(result.trades).toHaveLength(0);
    expect(result.account.openOrders).toHaveLength(0);
  });

  it("maps an actionable Four-Tab route into conservative ladder edges without changing TA formulas", () => {
    const checkpoint = cluster("checkpoint", 98, 99);
    const invalidation = cluster("invalidation", 94, 95);
    const targetX = cluster("target-x", 105, 106);
    const targetY = cluster("target-y", 110, 111);
    const targetZ = cluster("target-z", 115, 116);
    const snapshot: FourTabAnalysisSnapshot = {
      snapshotId: "snapshot-1",
      symbol: "XAUUSDT",
      primaryTimeframe: "15M",
      asOfCloseTime: 1_999,
      engineSnapshotIds: { TEST_ENGINE: "test-engine-snapshot" },
      directionStructure: {
        label: "Tăng",
        direction: "BULLISH",
        reason: "HH/HL",
      },
      priceMap: {
        checkpoint,
        targetX,
        targetY,
        targetZ,
        invalidation,
      },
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

    expect(leveragedLadderPlanFromFourTabSnapshot(snapshot)).toEqual({
      id: "four-tab-ladder:snapshot-1",
      signalCutoff: 1_999,
      direction: "LONG",
      checkpoint: { low: 98, high: 99 },
      invalidationPrice: 94,
      targetPrices: [105, 110, 115],
    });
  });
});
