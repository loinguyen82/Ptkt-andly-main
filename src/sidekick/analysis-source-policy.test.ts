import { describe, expect, it } from "vitest";
import type { AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import type { SidekickReactionLevel } from "./types";
import type { SidekickWorkspaceContext } from "./workspace-context";
import {
  filterSidekickReactionLevelsByAnalysisSources,
  filterSidekickWorkspaceByAnalysisSources,
} from "./analysis-source-policy";

const settings: AnalysisSourceSettings = {
  trendline: false,
  fib: true,
  pivot: false,
  ichimoku: false,
  volume: false,
};

const context: SidekickWorkspaceContext = {
  version: 1,
  contextId: "BTCUSDT:1H:1",
  market: { symbol: "BTCUSDT", timeframe: "1H", currentPrice: 100 },
  candles: {
    primary: {
      timeframe: "1H",
      candles: [{ openTime: 0, closeTime: 1, open: 99, high: 101, low: 98, close: 100, volume: 10, closed: true }],
    },
  },
  indicators: {
    rsi14: 55,
    ichimoku: { tenkan: 99, kijun: 98 },
  },
  engine: {
    direction: "BULLISH",
    priceMap: { checkpoint: { zone: { low: 101, high: 102 } } },
    snapshots: [
      { engineId: "STRUCTURE_HIERARCHY", snapshotId: "structure:1" },
      { engineId: "PIVOT", snapshotId: "pivot:1" },
      { engineId: "AUTO_TRENDLINE", snapshotId: "trendline:1" },
      { engineId: "AUTO_FIB", snapshotId: "fib:1" },
      { engineId: "ICHIMOKU", snapshotId: "ichimoku:1" },
      { engineId: "VOLUME_PROFILE", snapshotId: "volume:1" },
    ],
    pivot: { p: 100 },
    trendlines: [{ id: "line-1", side: "LOWER", price: 98 }],
    fibonacci: {
      direction: "BULLISH",
      levels: [{
        ratio: 0.618,
        price: 97,
        role: "RETRACEMENT",
        confluenceScore: 2.4,
        qualified: true,
        sourceFamilies: ["PIVOT", "ICHIMOKU", "OTHER_TIMEFRAME_FIB"],
      }],
    },
    ichimokuEngine: { bias: "BULLISH" },
    volume: { state: "STRONG", poc: { low: 99, high: 99 } },
  },
};

describe("Sidekick analysis source policy", () => {
  it("removes disabled raw engine facts while preserving independent plan and indicator facts", () => {
    const filtered = filterSidekickWorkspaceByAnalysisSources(context, settings);

    expect(filtered.indicators).toEqual({ rsi14: 55 });
    expect(filtered.engine).toMatchObject({
      direction: "BULLISH",
      priceMap: { checkpoint: { zone: { low: 101, high: 102 } } },
      fibonacci: {
        direction: "BULLISH",
        levels: [{ ratio: 0.618, price: 97, role: "RETRACEMENT", sourceFamilies: ["OTHER_TIMEFRAME_FIB"] }],
      },
      snapshots: [
        { engineId: "STRUCTURE_HIERARCHY", snapshotId: "structure:1" },
        { engineId: "AUTO_FIB", snapshotId: "fib:1" },
      ],
    });
    expect(filtered.engine?.fibonacci?.levels?.[0]?.confluenceScore).toBeUndefined();
    expect(filtered.engine?.fibonacci?.levels?.[0]?.qualified).toBeUndefined();
    expect(filtered.engine?.pivot).toBeUndefined();
    expect(filtered.engine?.trendlines).toBeUndefined();
    expect(filtered.engine?.ichimokuEngine).toBeUndefined();
    expect(filtered.engine?.volume).toBeUndefined();
  });

  it("keeps structural reaction levels when Trendline analysis is disabled", () => {
    const levels: SidekickReactionLevel[] = [
      { id: "trend", timeframe: "1H", side: "LONG", price: 98, strengthScore: 80, touches: 3, confirmedReactions: 2, distancePercent: 2, sourceKind: "TRENDLINE", asOfCloseTime: 1, isProbability: false },
      { id: "structure", timeframe: "1H", side: "SHORT", price: 103, strengthScore: 70, touches: 2, confirmedReactions: 2, distancePercent: 3, sourceKind: "STRUCTURE", asOfCloseTime: 1, isProbability: false },
    ];

    expect(filterSidekickReactionLevelsByAnalysisSources(levels, settings).map((level) => level.id)).toEqual(["structure"]);
  });

  it("removes the Fibonacci block when Auto Fib is disabled", () => {
    const filtered = filterSidekickWorkspaceByAnalysisSources(context, { ...settings, fib: false });
    expect(filtered.engine?.fibonacci).toBeUndefined();
    expect(filtered.engine?.snapshots?.some((snapshot) => snapshot.engineId === "AUTO_FIB")).toBe(false);
  });

  it("passes all source-specific facts through when every analysis source is enabled", () => {
    const allEnabled: AnalysisSourceSettings = { trendline: true, fib: true, pivot: true, ichimoku: true, volume: true };
    expect(filterSidekickWorkspaceByAnalysisSources(context, allEnabled)).toEqual(context);
  });
});
