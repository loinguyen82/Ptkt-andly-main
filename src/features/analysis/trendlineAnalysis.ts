import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { ConfluenceSourceLevel } from "@/confluence";
import type { DailyPivotRecord } from "@/pivot-engine";
import { autoTrendlineCandle, type EngineInput, type EngineOutput } from "@/spidertrend-auto-trendline";
import { analyzeTrendlineRuntime } from "./trendlineRuntime";

export interface TrendlineAnalysisRequest {
  symbol: string;
  timeframe: string;
  tickSize: number;
  klines: readonly BinanceFuturesKline[];
  /**
   * Pivot levels are presentation/confluence metadata. They must not alter
   * the native Auto Trendline candidate universe or Most Relevant selection:
   * those views are defined by the trendline engine's own quality policy.
   */
  pivotRecord?: DailyPivotRecord;
  ichimokuLevels?: readonly number[];
  /**
   * This is a genuine engine-input choice: switching wick/body changes the
   * candle values used to construct native trendline geometry.
   */
  drawingInput?: "WICK" | "BODY";
}

export interface TrendlineAnalysis {
  output: EngineOutput;
  pivotSources: ConfluenceSourceLevel[];
  ichimokuSources: ConfluenceSourceLevel[];
  trendlineSources: ConfluenceSourceLevel[];
  confluenceSources: ConfluenceSourceLevel[];
}

export function pivotConfluenceSources(record: DailyPivotRecord | undefined): ConfluenceSourceLevel[] {
  if (!record) return [];
  const levels = { p: record.p, r1: record.r1, r2: record.r2, r3: record.r3, s1: record.s1, s2: record.s2, s3: record.s3 };
  // These are classic Daily Pivot levels regardless of the chart timeframe.
  return Object.entries(levels).map(([referenceId, price]) => ({
    source: "pivot",
    timeframe: "1D",
    price,
    strength: 1,
    referenceId,
  }));
}

export function ichimokuConfluenceSources(
  levels: readonly number[] | undefined,
  timeframe?: string,
): ConfluenceSourceLevel[] {
  return (levels ?? [])
    .filter((price) => Number.isFinite(price))
    .map((price) => ({
      source: "ichimoku",
      ...(timeframe ? { timeframe } : {}),
      price,
      strength: 1,
    }));
}

export function trendlineConfluenceSources(output: EngineOutput): ConfluenceSourceLevel[] {
  const currentIndex = Math.max(0, output.diagnostics.candleCount - 1);
  return output.mostRelevantLines.flatMap((line) => {
    // A projected candidate with only its two construction anchors is not
    // independent support/resistance yet. Never let it reinforce Fib or
    // promote a Four-tab route before the engine's confirmation threshold.
    if (!line.features.tradeEligible) return [];
    const projectedPrice = line.geometry.scaleMode === "LINEAR"
      ? line.geometry.slope * currentIndex + line.geometry.intercept
      : Math.exp(line.geometry.slope * currentIndex + line.geometry.intercept);
    return Number.isFinite(projectedPrice) && projectedPrice > 0
      ? [{ source: "trendline" as const, price: projectedPrice, strength: 1, referenceId: line.id }]
      : [];
  });
}

export function buildTrendlineEngineInput(request: TrendlineAnalysisRequest): EngineInput {
  return {
    symbol: request.symbol,
    timeframe: request.timeframe,
    candles: request.klines.map((kline) => autoTrendlineCandle(kline, request.drawingInput)),
    tickSize: request.tickSize,
    drawingInput: request.drawingInput ?? "WICK",
  };
}

export function trendlineAnalysisFromOutput(
  request: TrendlineAnalysisRequest,
  output: EngineOutput,
): TrendlineAnalysis {
  const pivotSources = pivotConfluenceSources(request.pivotRecord);
  const ichimokuSources = ichimokuConfluenceSources(request.ichimokuLevels, request.timeframe);
  const trendlineSources = trendlineConfluenceSources(output);

  return {
    output,
    pivotSources,
    ichimokuSources,
    trendlineSources,
    confluenceSources: [...pivotSources, ...ichimokuSources, ...trendlineSources],
  };
}

export function emptyTrendlineOutput(symbol: string, timeframe: string, candleCount: number, warning: string): EngineOutput {
  return {
    snapshotId: `${symbol}:${timeframe}:${warning}`,
    symbol,
    timeframe,
    allLines: [],
    moreLines: [],
    mostRelevantLines: [],
    diagnostics: {
      candleCount,
      segmentCount: 0,
      reactionHighCount: 0,
      reactionLowCount: 0,
      latentPairCount: 0,
      generatedGeometryCount: 0,
      cappedGeometryCount: 0,
      dedupedGeometryCount: 0,
      allCount: 0,
      moreCount: 0,
      mostRelevantCount: 0,
      capApplied: false,
      runtimeMs: 0,
      warnings: [warning],
    },
  };
}

export function buildTrendlineAnalysis(request: TrendlineAnalysisRequest): TrendlineAnalysis {
  const output = analyzeTrendlineRuntime({ input: buildTrendlineEngineInput(request) });
  return trendlineAnalysisFromOutput(request, output);
}
