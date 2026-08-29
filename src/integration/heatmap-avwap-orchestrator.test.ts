import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS } from "@/contracts/analysis-source-settings";
import { FourTabAnalysisOrchestrator } from "./orchestrator-v2";

const closePattern = [100, 102, 105, 102, 100, 98, 100, 102];

function waveCandles(repeats = 8): Candle[] {
  return Array.from({ length: closePattern.length * repeats }, (_, index) => {
    const close = closePattern[index % closePattern.length];
    return {
      openTime: index * 60_000,
      closeTime: (index + 1) * 60_000,
      open: close - 0.1,
      high: close + 0.4,
      low: close - 0.4,
      close,
      volume: 100 + (index % 11) * 10,
      closed: true,
    };
  });
}

function context(candles: readonly Candle[]): AnalysisContext {
  const latestClosed = [...candles].reverse().find((candle) => candle.closed);
  return {
    symbol: "BTCUSDT",
    timeframe: "1H",
    timeframeRole: "PRIMARY_THESIS",
    candles,
    asOfCloseTime: latestClosed?.closeTime ?? 0,
    tickSize: 0.1,
  };
}

describe("Four-Tab native engine integration", () => {
  it("registers deterministic native engine provenance and chart objects", () => {
    const result = new FourTabAnalysisOrchestrator().analyze(context(waveCandles()));

    expect(result.engineSnapshotIds).toMatchObject({
      SUPPORT_RESISTANCE_HEATMAP: expect.any(String),
      CHART_PATTERNS: expect.any(String),
      ANCHORED_VWAP: expect.any(String),
      ANCHORED_VOLUME_PROFILE: expect.any(String),
      HORIZONTAL_ZONES: expect.any(String),
    });
    expect(result.chartObjects?.some((object) => object.sourceEngine === "SUPPORT_RESISTANCE_HEATMAP" && object.rendererKind === "ZONE")).toBe(true);
    expect(result.chartObjects?.some((object) => object.sourceEngine === "ANCHORED_VWAP" && object.rendererKind === "INDICATOR_COMPONENT")).toBe(true);
    expect(result.chartObjects?.some((object) => object.sourceEngine === "ANCHORED_VOLUME_PROFILE" && (object.rendererKind === "LEVEL" || object.rendererKind === "ZONE"))).toBe(true);
    // Pattern snapshots are always registered for provenance even if no actionable
    // current pattern exists; only actionable/recent patterns emit chart objects.
    expect(result.engineSnapshotIds.CHART_PATTERNS).toBeTruthy();
    // Horizontal zones stay registered for liquidity/breakout provenance even though
    // Heatmap becomes the horizontal route/confluence source when it has cells.
    expect(result.engineSnapshotIds.HORIZONTAL_ZONES).toBeTruthy();
  });

  it("keeps non-volume native engines active when volume source is disabled", () => {
    const result = new FourTabAnalysisOrchestrator().analyze(
      context(waveCandles()),
      {},
      { ...DEFAULT_ANALYSIS_SOURCE_SETTINGS, volume: false },
    );

    expect(result.engineSnapshotIds.SUPPORT_RESISTANCE_HEATMAP).toBeTruthy();
    expect(result.engineSnapshotIds.CHART_PATTERNS).toBeTruthy();
    expect(result.engineSnapshotIds.ANCHORED_VWAP).toBeUndefined();
    expect(result.engineSnapshotIds.ANCHORED_VOLUME_PROFILE).toBeUndefined();
    expect(result.chartObjects?.some((object) => object.sourceEngine === "SUPPORT_RESISTANCE_HEATMAP")).toBe(true);
    expect(result.chartObjects?.some((object) => object.sourceEngine === "ANCHORED_VWAP")).toBe(false);
    expect(result.chartObjects?.some((object) => object.sourceEngine === "ANCHORED_VOLUME_PROFILE")).toBe(false);
    expect(result.participationLiquidity).toMatchObject({
      label: "DISABLED",
      reason: "Nguồn volume đã tắt",
    });
  });

  it("ignores a forming terminal candle across native closed-candle engines", () => {
    const closed = waveCandles();
    const baseline = new FourTabAnalysisOrchestrator().analyze(context(closed));
    const forming: Candle = {
      openTime: closed.length * 60_000,
      closeTime: (closed.length + 1) * 60_000,
      open: 100,
      high: 1_000,
      low: 1,
      close: 900,
      volume: 1_000_000,
      closed: false,
    };
    const withForming = new FourTabAnalysisOrchestrator().analyze(context([...closed, forming]));

    expect(withForming.engineSnapshotIds.SUPPORT_RESISTANCE_HEATMAP).toBe(baseline.engineSnapshotIds.SUPPORT_RESISTANCE_HEATMAP);
    expect(withForming.engineSnapshotIds.CHART_PATTERNS).toBe(baseline.engineSnapshotIds.CHART_PATTERNS);
    expect(withForming.engineSnapshotIds.ANCHORED_VWAP).toBe(baseline.engineSnapshotIds.ANCHORED_VWAP);
    expect(withForming.engineSnapshotIds.ANCHORED_VOLUME_PROFILE).toBe(baseline.engineSnapshotIds.ANCHORED_VOLUME_PROFILE);
  });
});