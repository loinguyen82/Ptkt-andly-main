import { describe, expect, it } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { adaptFourTabSnapshot } from "./integration-adapter";

function cluster(
  id: string,
  price: number,
  engineId: string,
  label: string,
): LevelCluster {
  return {
    id,
    zone: { low: price, high: price },
    members: [{
      id: `${id}:member`,
      engineId,
      snapshotId: `${engineId}:snapshot`,
      zone: { low: price, high: price },
      strength: 0.8,
      independenceKey: `${engineId}:${id}`,
      label,
    }],
    independentSourceCount: 1,
    strengthScore: 0.8,
  };
}

function snapshot(
  checkpoint: LevelCluster,
  primaryTimeframe = "15M",
): FourTabAnalysisSnapshot {
  const targetX = cluster("target", 110, "AUTO_TRENDLINE", "Trendline target");
  const invalidation = cluster("invalid", 90, "AUTO_TRENDLINE", "Trendline invalidation");
  return {
    snapshotId: "snapshot",
    symbol: "BTCUSDT",
    primaryTimeframe,
    asOfCloseTime: 1,
    engineSnapshotIds: {},
    directionStructure: { label: "Tăng", direction: "BULLISH", reason: "test" },
    priceMap: { checkpoint, targetX, invalidation },
    participationLiquidity: { label: "MODERATE", reason: "test", partial: false },
    decisionScenario: {
      state: "WATCH",
      direction: "BULLISH",
      confidence: "Khá",
      branches: [{
        type: "PRIMARY",
        direction: "BULLISH",
        reason: "test",
        checkpoint,
        targetX,
        invalidation,
      }],
    },
  };
}

describe("Sidekick source timeframe provenance", () => {
  it("keeps a Daily Pivot source distinct from the intraday chart timeframe", () => {
    const checkpoint = cluster("pivot-entry", 100, "PIVOT", "Pivot S3");
    const candidate = adaptFourTabSnapshot(snapshot(checkpoint, "15M"), 101)[0];

    expect(candidate.chartTimeframe).toBe("15M");
    expect(candidate.sourceTimeframe).toBe("1D");
    expect(candidate.primarySource).toMatchObject({ engineId: "PIVOT", label: "Pivot S3" });
  });

  it("keeps primary-timeframe protected sources on the chart timeframe", () => {
    const checkpoint = cluster("trendline-entry", 100, "AUTO_TRENDLINE", "Trendline hỗ trợ");
    const candidate = adaptFourTabSnapshot(snapshot(checkpoint, "4H"), 101)[0];

    expect(candidate.chartTimeframe).toBe("4H");
    expect(candidate.sourceTimeframe).toBe("4H");
    expect(candidate.primarySource.engineId).toBe("AUTO_TRENDLINE");
  });
});
