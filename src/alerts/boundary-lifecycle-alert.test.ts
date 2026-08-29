import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { boundaryLifecycleAlerts } from "./boundary-lifecycle-alert";

function cluster(id: string, low: number, high: number): LevelCluster {
  return { id, zone: { low, high }, members: [], independentSourceCount: 1, strengthScore: 0.8 };
}

function snapshot(asOfCloseTime: number): FourTabAnalysisSnapshot {
  const checkpoint = cluster("checkpoint", 100, 101);
  const targetX = cluster("target", 110, 111);
  const invalidation = cluster("invalid", 90, 91);
  return {
    snapshotId: `snapshot-${asOfCloseTime}`,
    symbol: "BTCUSDT",
    primaryTimeframe: "1H",
    asOfCloseTime,
    engineSnapshotIds: {},
    directionStructure: { label: "up", direction: "BULLISH", reason: "test" },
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

describe("boundary lifecycle alerts", () => {
  it("emits a deterministic checkpoint reaction only on the current cutoff", () => {
    const current = snapshot(120_000);
    const history = [
      candle(60_000, 105, 105, 104, 104.5),
      candle(120_000, 101.1, 102, 100.4, 101.2),
    ];
    const first = boundaryLifecycleAlerts(current, history);
    const second = boundaryLifecycleAlerts(current, history);

    expect(first).toHaveLength(1);
    expect(first[0].boundaryKey).toBe("checkpoint");
    expect(first[0].state).toBe("REJECTED");
    expect(first[0].confirmedAt).toBe(120_000);
    expect(second[0].id).toBe(first[0].id);
  });

  it("does not emit from stale history missing the snapshot cutoff", () => {
    expect(boundaryLifecycleAlerts(snapshot(120_000), [candle(60_000, 105, 105, 104, 104.5)]))
      .toEqual([]);
  });
});
