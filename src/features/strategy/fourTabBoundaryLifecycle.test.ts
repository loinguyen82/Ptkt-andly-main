import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import {
  evaluateFourTabBoundaryLifecycles,
  fourTabBoundaryLifecycleFacts,
} from "./fourTabBoundaryLifecycle";

function cluster(id: string, low: number, high: number): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [],
    independentSourceCount: 1,
    strengthScore: 0.8,
  };
}

function snapshot(asOfCloseTime: number): FourTabAnalysisSnapshot {
  const checkpoint = cluster("checkpoint", 100, 101);
  const targetX = cluster("target-x", 110, 111);
  const invalidation = cluster("invalidation", 90, 91);
  return {
    snapshotId: `snapshot-${asOfCloseTime}`,
    symbol: "BTCUSDT",
    primaryTimeframe: "1H",
    asOfCloseTime,
    engineSnapshotIds: {},
    directionStructure: {
      label: "Tăng",
      direction: "BULLISH",
      reason: "test",
    },
    priceMap: { checkpoint, targetX, invalidation },
    participationLiquidity: {
      label: "test",
      reason: "test",
      partial: false,
    },
    decisionScenario: {
      state: "CONFIRMED",
      direction: "BULLISH",
      confidence: "Khá",
      createdAtCloseTime: 60_000,
      checkpoint,
      targetX,
      invalidation,
      branches: [{
        type: "PRIMARY",
        direction: "BULLISH",
        reason: "test",
        checkpoint,
        targetX,
        invalidation,
      }],
    } as FourTabAnalysisSnapshot["decisionScenario"] & { checkpoint: LevelCluster },
  };
}

function candle(closeTime: number, open: number, high: number, low: number, close: number): Candle {
  return {
    openTime: closeTime - 60_000,
    closeTime,
    open,
    high,
    low,
    close,
    volume: 1,
    closed: true,
  };
}

describe("Four-Tab boundary lifecycle", () => {
  it("replays the route from scenario creation and exposes shared scalar facts", () => {
    const candles = [
      candle(60_000, 105, 105, 104, 104.5),
      candle(120_000, 101.2, 102, 100.4, 101.3),
    ];
    const current = snapshot(120_000);
    const lifecycle = evaluateFourTabBoundaryLifecycles(current, candles);
    const facts = fourTabBoundaryLifecycleFacts(current, candles);

    expect(lifecycle.checkpoint?.state).toBe("REJECTED");
    expect(lifecycle.checkpoint?.touchCount).toBe(1);
    expect(lifecycle.targetX?.state).toBe("CREATED");
    expect(lifecycle.invalidation?.state).toBe("CREATED");
    expect(facts["boundary.checkpoint.state"]).toBe("REJECTED");
    expect(facts["boundary.checkpoint.touchCount"]).toBe(1);
  });

  it("refuses to derive lifecycle from stale history without the exact snapshot cutoff", () => {
    const current = snapshot(120_000);
    const stale = [candle(60_000, 105, 105, 104, 104.5)];
    const lifecycle = evaluateFourTabBoundaryLifecycles(current, stale);

    expect(lifecycle).toEqual({});
  });

  it("uses the opposite boundary role for bearish routes", () => {
    const bullish = snapshot(120_000);
    const bearish: FourTabAnalysisSnapshot = {
      ...bullish,
      decisionScenario: {
        ...bullish.decisionScenario,
        direction: "BEARISH",
        branches: bullish.decisionScenario.branches?.map((branch) => ({ ...branch, direction: "BEARISH" })),
      },
      priceMap: {
        checkpoint: cluster("checkpoint-short", 110, 111),
        targetX: cluster("target-short", 100, 101),
        invalidation: cluster("invalidation-short", 120, 121),
      },
    };
    const primary = bearish.decisionScenario.branches?.[0];
    if (primary) {
      primary.checkpoint = bearish.priceMap.checkpoint;
      primary.targetX = bearish.priceMap.targetX;
      primary.invalidation = bearish.priceMap.invalidation;
    }
    const candles = [
      candle(60_000, 105, 106, 104, 105),
      candle(120_000, 109.8, 110.6, 108.5, 109),
    ];

    expect(evaluateFourTabBoundaryLifecycles(bearish, candles).checkpoint?.state).toBe("REJECTED");
  });
});
