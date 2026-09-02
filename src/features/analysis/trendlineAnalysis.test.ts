import { describe, expect, it } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { DailyPivotRecord } from "@/pivot-engine";
import type { EngineOutput } from "@/spidertrend-auto-trendline";
import {
  buildTrendlineAnalysis,
  buildTrendlineEngineInput,
  ichimokuConfluenceSources,
  pivotConfluenceSources,
  trendlineConfluenceSources,
} from "./trendlineAnalysis";

const HOUR_MS = 3_600_000;
const SERIES_START = 1_700_000_000_000;

function zigzagKlines(count: number, base: number, amplitude: number): BinanceFuturesKline[] {
  return Array.from({ length: count }, (_, index) => {
    const swing = Math.sin(index / 4) * amplitude;
    const drift = index * amplitude * 0.05;
    const open = base + swing + drift;
    const close = base + Math.sin((index + 1) / 4) * amplitude + drift;
    return {
      openTime: SERIES_START + index * HOUR_MS,
      closeTime: SERIES_START + (index + 1) * HOUR_MS - 1,
      open,
      high: Math.max(open, close) + amplitude * 0.3,
      low: Math.min(open, close) - amplitude * 0.3,
      close,
      volume: 100 + index,
    };
  });
}

const pivotRecord = {
  p: 100,
  r1: 102,
  r2: 104,
  r3: 106,
  s1: 98,
  s2: 96,
  s3: 94,
} as DailyPivotRecord;

describe("pivotConfluenceSources", () => {
  it("returns no sources without a pivot record", () => {
    expect(pivotConfluenceSources(undefined)).toEqual([]);
  });

  it("maps the seven classic Daily levels with reference ids", () => {
    const sources = pivotConfluenceSources(pivotRecord);
    expect(sources).toHaveLength(7);
    expect(sources.map((source) => source.referenceId)).toEqual(["p", "r1", "r2", "r3", "s1", "s2", "s3"]);
    expect(sources.every((source) => source.source === "pivot" && source.strength === 1 && source.timeframe === "1D")).toBe(true);
  });
});

describe("ichimokuConfluenceSources", () => {
  it("drops non-finite levels and tags the current timeframe", () => {
    expect(ichimokuConfluenceSources([101, Number.NaN, Number.POSITIVE_INFINITY, 99], "4H")).toEqual([
      { source: "ichimoku", timeframe: "4H", price: 101, strength: 1 },
      { source: "ichimoku", timeframe: "4H", price: 99, strength: 1 },
    ]);
  });

  it("returns no sources when levels are missing", () => {
    expect(ichimokuConfluenceSources(undefined, "4H")).toEqual([]);
  });
});

describe("buildTrendlineAnalysis", () => {
  const request = {
    symbol: "BTC/USDT",
    timeframe: "4H",
    tickSize: 0.1,
    klines: zigzagKlines(160, 100, 4),
    pivotRecord,
    ichimokuLevels: [101, 99],
  };

  it("is deterministic for identical input", () => {
    const first = buildTrendlineAnalysis(request);
    const second = buildTrendlineAnalysis(request);
    expect(first.output.engineVersion).toBe("V2");
    expect(second.output.snapshotId).toBe(first.output.snapshotId);
    expect(second.output.mostRelevantLines.map((line) => line.id)).toEqual(
      first.output.mostRelevantLines.map((line) => line.id),
    );
  });

  it("forwards symbol and timeframe to the engine", () => {
    const analysis = buildTrendlineAnalysis(request);
    expect(analysis.output.symbol).toBe("BTC/USDT");
    expect(analysis.output.timeframe).toBe("4H");
    expect(analysis.output.diagnostics.candleCount).toBeGreaterThan(0);
    expect(analysis.ichimokuSources.every((source) => source.timeframe === "4H")).toBe(true);
  });

  it("keeps external engines out of native Trendline input while retaining Pivot as confluence", () => {
    const withPivot = buildTrendlineEngineInput(request);
    const withoutPivot = buildTrendlineEngineInput({ ...request, pivotRecord: undefined });

    expect(withPivot.pivotRange).toBeUndefined();
    expect(withPivot.confluenceLevels).toBeUndefined();
    expect(withoutPivot.confluenceLevels).toBeUndefined();
    expect(buildTrendlineAnalysis(request).output.snapshotId).toBe(
      buildTrendlineAnalysis({ ...request, pivotRecord: undefined }).output.snapshotId,
    );
    expect(buildTrendlineAnalysis(request).output.mostRelevantLines.map((line) => line.id)).toEqual(
      buildTrendlineAnalysis({ ...request, pivotRecord: undefined }).output.mostRelevantLines.map((line) => line.id),
    );
  });

  it("does not pass the UI score threshold into native engine settings", () => {
    const legacyPresentationRequest = { ...request, minimumScore: 95 } as typeof request;
    expect(buildTrendlineEngineInput(legacyPresentationRequest).settings).toBeUndefined();
  });

  it("maps Analysis Type to HH/LL reaction windows without changing anchor-pair spacing", () => {
    const enhanced = buildTrendlineEngineInput({ ...request, analysisType: "enhanced" });
    const standard = buildTrendlineEngineInput({ ...request, analysisType: "standard" });
    const original = buildTrendlineEngineInput({ ...request, analysisType: "original" });

    expect(enhanced.settings).toMatchObject({ reactionLeftBars: 3, reactionRightBars: 3 });
    expect(standard.settings).toMatchObject({ reactionLeftBars: 6, reactionRightBars: 6 });
    expect(original.settings).toMatchObject({ reactionLeftBars: 12, reactionRightBars: 12 });
    expect(enhanced.settings?.hlLength).toBeUndefined();
    expect(standard.settings?.hlLength).toBeUndefined();
    expect(original.settings?.hlLength).toBeUndefined();
  });

  it("uses the shared 1H Analysis Type profile", () => {
    expect(buildTrendlineEngineInput({ ...request, timeframe: "1H", analysisType: "standard" }).settings)
      .toMatchObject({ reactionLeftBars: 8, reactionRightBars: 8 });
  });

  it("emits the current projected price once per most-relevant line", () => {
    const analysis = buildTrendlineAnalysis(request);
    expect(analysis.trendlineSources).toHaveLength(
      analysis.output.mostRelevantLines.filter((line) => line.features.tradeEligible).length,
    );
    expect(analysis.trendlineSources.every((source) => source.source === "trendline")).toBe(true);
  });

  it("projects a sloped trendline at the latest closed bar instead of reusing its anchors", () => {
    const output = {
      mostRelevantLines: [{
        id: "sloped-line",
        geometry: {
          scaleMode: "LINEAR",
          slope: 2,
          intercept: 90,
          anchorA: { price: 90 },
          anchorB: { price: 92 },
        },
        features: { tradeEligible: true },
      }],
      diagnostics: { candleCount: 11 },
    } as unknown as EngineOutput;

    expect(trendlineConfluenceSources(output)).toEqual([{
      source: "trendline",
      price: 110,
      strength: 1,
      referenceId: "sloped-line",
    }]);
  });

  it("does not publish an unconfirmed construction line as confluence", () => {
    const output = {
      mostRelevantLines: [{
        id: "two-anchor-candidate",
        geometry: { scaleMode: "LINEAR", slope: 0, intercept: 100 },
        features: { tradeEligible: false },
      }],
      diagnostics: { candleCount: 11 },
    } as unknown as EngineOutput;

    expect(trendlineConfluenceSources(output)).toEqual([]);
  });

  it("combines pivot, ichimoku and trendline sources", () => {
    const analysis = buildTrendlineAnalysis(request);
    expect(analysis.confluenceSources).toHaveLength(
      analysis.pivotSources.length + analysis.ichimokuSources.length + analysis.trendlineSources.length,
    );
  });

  it("changes deduplication behaviour when the contract tick size changes", () => {
    const fine = buildTrendlineAnalysis({ ...request, tickSize: 0.01 });
    const coarse = buildTrendlineAnalysis({ ...request, tickSize: 50 });
    expect(fine.output.engineVersion).toBe("V2");
    expect(coarse.output.engineVersion).toBe("V2");
    expect(fine.output.snapshotId).not.toBe(coarse.output.snapshotId);
    expect(fine.output.diagnostics.generatedGeometryCount).toBeGreaterThanOrEqual(0);
    expect(coarse.output.diagnostics.dedupedGeometryCount).toBeGreaterThanOrEqual(0);
  });

  it("ignores the still-open candle so results do not repaint intrabar", () => {
    const closed = request.klines;
    const openCandle: BinanceFuturesKline = {
      ...closed[closed.length - 1],
      openTime: SERIES_START + closed.length * HOUR_MS,
      closeTime: Date.now() + HOUR_MS,
      close: 999,
      high: 1_000,
    };
    const withOpen = buildTrendlineAnalysis({ ...request, klines: [...closed, openCandle] });
    const withoutOpen = buildTrendlineAnalysis(request);
    expect(withOpen.output.snapshotId).toBe(withoutOpen.output.snapshotId);
  });

  it("returns an empty universe when there are too few closed candles", () => {
    const analysis = buildTrendlineAnalysis({ ...request, klines: zigzagKlines(5, 100, 4) });
    expect(analysis.output.mostRelevantLines).toEqual([]);
    expect(analysis.output.diagnostics.warnings).toContain("NOT_ENOUGH_CLOSED_CANDLES");
    expect(analysis.trendlineSources).toEqual([]);
  });
});
