import type { AutomatedAnalysisType } from "@/analysis-settings/automated-analysis-type";
import { automatedAnalysisDistance } from "@/analysis-settings/automated-analysis-type";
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
  /** Pivot levels are presentation/confluence metadata only. */
  pivotRecord?: DailyPivotRecord;
  ichimokuLevels?: readonly number[];
  drawingInput?: "WICK" | "BODY";
  /** Shared Trends/Auto Fib sensitivity selection. */
  analysisType?: AutomatedAnalysisType;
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
  const levels = {
    p: record.p,
    r1: record.r1,
    r2: record.r2,
    r3: record.r3,
    r4: record.r4,
    s1: record.s1,
    s2: record.s2,
    s3: record.s3,
    s4: record.s4,
  };
  return Object.entries(levels)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]))
    .map(([referenceId, price]) => ({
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
  const analysisDistance = request.analysisType
    ? automatedAnalysisDistance(request.analysisType, request.timeframe)
    : undefined;
  return {
    symbol: request.symbol,
    timeframe: request.timeframe,
    candles: request.klines.map((kline) => autoTrendlineCandle(kline, request.drawingInput)),
    tickSize: request.tickSize,
    drawingInput: request.drawingInput ?? "WICK",
    ...(analysisDistance === undefined ? {} : {
      // TrendSpider's public HH/LL control describes the extrema window used
      // to find base points. In V1 that owner is reactionLeft/RightBars; V1
      // hlLength is a different invariant (minimum distance between anchors).
      settings: {
        reactionLeftBars: analysisDistance,
        reactionRightBars: analysisDistance,
      },
    }),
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
