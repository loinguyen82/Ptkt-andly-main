import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import {
  analyzeSupportResistanceHeatmap,
  promoteHeatmapZoneToBoundary,
  type SupportResistanceHeatmapPolicy,
} from "./support-resistance-heatmap";

const minute = 60_000;
const candle = (index: number, low: number, high: number, closed = true): Candle => ({
  openTime: index * minute,
  closeTime: (index + 1) * minute,
  open: (low + high) / 2,
  high,
  low,
  close: (low + high) / 2,
  volume: 100 + index,
  closed,
});

const series: Candle[] = [
  candle(0, 102, 108),
  candle(1, 101, 109),
  candle(2, 100, 110),
  candle(3, 102, 108),
  candle(4, 103, 107),
  candle(5, 101.2, 109.2),
  candle(6, 100.2, 110.2),
  candle(7, 102, 108),
  candle(8, 104, 106),
];

const policy: SupportResistanceHeatmapPolicy = {
  pivotWindow: 1,
  atrPeriod: 3,
  clusterAtrFraction: 0.2,
  clusterMinBps: 1,
  recencyHalfLifeBars: 20,
  minTouchesForPromotion: 2,
  minScoreForPromotion: 0.4,
  maxZones: 10,
};

const context = (candles: readonly Candle[], asOfCloseTime = candles.filter((item) => item.closed).at(-1)?.closeTime ?? 0): AnalysisContext => ({
  symbol: "BTCUSDT",
  timeframe: "1H",
  timeframeRole: "PRIMARY_THESIS",
  candles,
  asOfCloseTime,
  tickSize: 0.1,
});

describe("support resistance heatmap", () => {
  it("uses only confirmed pivots and does not look ahead", () => {
    const beforeConfirmation = analyzeSupportResistanceHeatmap(context(series.slice(0, 3)), policy);
    const afterConfirmation = analyzeSupportResistanceHeatmap(context(series.slice(0, 4)), policy);
    expect(beforeConfirmation.payload?.zones.some((zone) => zone.pivotIds.includes(`low:${series[2].openTime}`))).toBe(false);
    expect(afterConfirmation.payload?.zones.some((zone) => zone.pivotIds.includes(`low:${series[2].openTime}`))).toBe(true);
  });

  it("clusters nearby confirmed pivots and promotes qualified cells", () => {
    const snapshot = analyzeSupportResistanceHeatmap(context(series), policy);
    const support = snapshot.payload?.zones.find((zone) => zone.role === "SUPPORT" && zone.touchCount >= 2);
    expect(support).toBeDefined();
    expect(support?.promoted).toBe(true);
    const boundary = support ? promoteHeatmapZoneToBoundary(support) : null;
    expect(boundary?.role).toBe("SUPPORT");
    expect(boundary?.zone.low).toBeLessThanOrEqual(100);
    expect(boundary?.zone.high).toBeGreaterThanOrEqual(100.2);
  });

  it("ignores forming candles even when they contain extreme prices", () => {
    const baseline = analyzeSupportResistanceHeatmap(context(series), policy);
    const forming = candle(9, 1, 999, false);
    const withForming = analyzeSupportResistanceHeatmap(context([...series, forming], forming.closeTime), policy);
    expect(withForming.payload).toEqual(baseline.payload);
  });

  it("has batch/incremental cutoff parity and deterministic ordering", () => {
    const incremental = series.map((_, index) => analyzeSupportResistanceHeatmap(context(series.slice(0, index + 1)), policy));
    const batch = analyzeSupportResistanceHeatmap(context(series), policy);
    expect(incremental.at(-1)?.payload).toEqual(batch.payload);
    expect(analyzeSupportResistanceHeatmap(context(series), policy).payload).toEqual(batch.payload);
  });

  it("freezes promoted boundary coordinates instead of following later heatmap drift", () => {
    const first = analyzeSupportResistanceHeatmap(context(series.slice(0, 8)), policy);
    const zone = first.payload?.zones.find((item) => item.promoted && item.role === "SUPPORT");
    expect(zone).toBeDefined();
    const frozen = zone ? promoteHeatmapZoneToBoundary(zone) : null;
    const frozenCopy = frozen && { low: frozen.zone.low, high: frozen.zone.high };
    const later = analyzeSupportResistanceHeatmap(context([...series, candle(9, 99.7, 109)]), policy);
    expect(later.payload).toBeDefined();
    expect(frozen?.zone).toEqual(frozenCopy);
  });
});
