import { describe, expect, it } from "vitest";
import type { Candle } from "@/core/types";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS } from "@/contracts/analysis-source-settings";
import { FourTabAnalysisOrchestrator } from "./orchestrator-v2";
import type { FourTabAnalysisSnapshot, LevelCluster } from "./four-tab-snapshot-v2";

const closes = [
  100, 102, 104, 106, 104, 102, 100, 98, 102, 104, 106, 110, 108, 106,
  104, 102, 106, 108, 110, 114, 112, 110, 108, 106, 110, 112, 114, 118,
  116, 114, 112, 110, 114, 116, 118, 120, 119, 118, 119, 120,
];

const candles: Candle[] = closes.map((close, index) => ({
  openTime: index * 100,
  closeTime: index * 100 + 99,
  open: close - 0.1,
  high: close + 0.4,
  low: close - 0.4,
  close,
  volume: 20,
  closed: true,
}));

const pivot = {
  p: 121,
  r1: 123,
  r2: 125,
  r3: 127,
  s1: 119,
  s2: 117,
  s3: 115,
  symbol: "BTCUSDT",
  referencePeriodId: "d1",
  effectivePeriodId: "d2",
  referenceStartTimeMs: 1,
  effectiveFromMs: 2,
  referenceHigh: 123,
  referenceLow: 115,
  referenceClose: 120,
  referenceMode: "provider-daily" as const,
  nonCanonical: false,
  sessionMode: "native" as const,
};

const context = {
  symbol: "BTCUSDT",
  timeframe: "1H",
  timeframeRole: "PRIMARY_THESIS" as const,
  candles,
  asOfCloseTime: candles.at(-1)!.closeTime,
  tickSize: 0.1,
};

function routeClusters(snapshot: FourTabAnalysisSnapshot): LevelCluster[] {
  return [
    snapshot.priceMap.checkpoint,
    snapshot.priceMap.targetX,
    snapshot.priceMap.targetY,
    snapshot.priceMap.targetZ,
    snapshot.priceMap.invalidation,
  ].filter((cluster): cluster is LevelCluster => cluster !== undefined);
}

function routeUsesEngine(snapshot: FourTabAnalysisSnapshot, engineId: string): boolean {
  return routeClusters(snapshot).some((cluster) => cluster.members.some((member) => member.engineId === engineId));
}

describe("FourTab source-policy route retention", () => {
  it("drops retained route provenance from a source as soon as that source is disabled", () => {
    const orchestrator = new FourTabAnalysisOrchestrator();
    const enabledSettings = {
      ...DEFAULT_ANALYSIS_SOURCE_SETTINGS,
      fib: false,
      trendline: false,
      ichimoku: false,
      volume: false,
      pivot: true,
    };

    const enabled = orchestrator.analyze(context, { pivot }, enabledSettings);
    expect(enabled.directionStructure.direction).toBe("BULLISH");
    expect(enabled.priceMap.checkpoint).toBeDefined();
    expect(enabled.priceMap.targetX).toBeDefined();
    expect(enabled.priceMap.invalidation).toBeDefined();
    expect(routeUsesEngine(enabled, "PIVOT")).toBe(true);

    const disabled = orchestrator.analyze(
      context,
      { pivot },
      { ...enabledSettings, pivot: false },
    );

    expect(disabled.engineSnapshotIds.PIVOT).toBeUndefined();
    expect(routeUsesEngine(disabled, "PIVOT")).toBe(false);
    expect(disabled.retainedEngineSnapshotIds?.PIVOT).toBeUndefined();
  });
});
