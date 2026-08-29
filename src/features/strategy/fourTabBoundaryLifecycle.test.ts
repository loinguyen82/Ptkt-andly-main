import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import {
  evaluateFourTabBoundaryLifecycles,
  fourTabBoundaryLifecycleFacts,
} from "./fourTabBoundaryLifecycle";

function cluster(id: string, low: number, high: number): LevelCluster {
  return { id, zone: { low, high }, members: [], independentSourceCount: 1, strengthScore: 0.8 };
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
    directionStructure: { label: "Tăng", direction: "BULLISH", reason: "test" },
    priceMap: { checkpoint, targetX, invalidation },
    participationLiquidity: { label: "test", reason: "test", partial: false },
    decisionScenario: {
      state: "CONFIRMED",
      direction: "BULLISH",
      confidence: "Khá",
      createdAtCloseTime: 60_000,
      targetX,
      invalidation,
      branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "test", checkpoint, targetX, invalidation }],
    },
  };
}

function candle(closeTime: number, open: number, high: number, low: number, close: number): Candle {
  return { openTime: closeTime - 60_000, closeTime, open, high, low, close, volume: 1, closed: true };
}

describe("Four-Tab boundary lifecycle", () => {
  it("derives route lifecycle from exact closed history and exposes scalar facts", () => {
    const current = snapshot(120_000);
    const history = [
      candle(60_000, 105, 105, 104, 104.5),
      candle(120_000, 101.1, 102, 100.4, 101.2),
    ];
    const lifecycle = evaluateFourTabBoundaryLifecycles(current, history);
    const facts = fourTabBoundaryLifecycleFacts(current, history);

    expect(lifecycle.checkpoint?.state).toBe("REJECTED");
    expect(lifecycle.targetX?.state).toBe("CREATED");
    expect(facts["boundary.checkpoint.state"]).toBe("REJECTED");
    expect(facts["boundary.checkpoint.touchCount"]).toBe(1);
  });

  it("fails closed when history does not end at the snapshot cutoff", () => {
    const current = snapshot(120_000);
    expect(evaluateFourTabBoundaryLifecycles(current, [candle(60_000, 105, 105, 104, 104.5)]))
      .toEqual({});
    expect(fourTabBoundaryLifecycleFacts(current, [candle(60_000, 105, 105, 104, 104.5)]))
      .toEqual({});
  });
});
