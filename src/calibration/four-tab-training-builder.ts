import type { BinanceFuturesKline } from "@/api/binanceFutures";
import {
  autoFibEngine,
  defaultProfile,
  defaultStructuralProfile,
  DEFAULT_FIB_RATIOS,
  nextOppositeStructuralPoint,
} from "@/auto-fib";
import type { Candle } from "@/core/types";
import { timeframes, type Timeframe } from "@/data/tradingData";
import { analyzeStructure, type StructureSnapshot } from "@/engines/structure-hierarchy";
import { buildTrendlineAnalysis } from "@/features/analysis/trendlineAnalysis";
import { resolveMtfTimeframes } from "@/features/market/mtf-timeframe-policy";
import type { DataCoverage, FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { MtfSnapshot } from "@/integration/mtf-coordinator";
import { resolveMtfCoverage } from "@/integration/mtf-coverage";
import { buildMtfStructureRoleContext, structureDirection } from "@/integration/mtf-role-context";
import { FourTabAnalysisOrchestrator } from "@/integration/orchestrator-v2";
import { buildCurrentDailyPivotRecords, type DailyBar, type DailyPivotRecord } from "@/pivot-engine";
import { BINANCE_DAILY_PERIOD_MS, getBinanceDailyPeriodId } from "@/pivot-engine/binance-daily-adapter";
import { spiderCandleFromBinance } from "@/spidertrend-ichimoku/binance-adapter";
import { MultiTimeframeIchimokuManager } from "@/spidertrend-ichimoku/mtf/manager";
import type { ConfluenceLevel, IchimokuAnalysisSnapshot, Timeframe as IchimokuTimeframe } from "@/spidertrend-ichimoku/types";

export interface FourTabTrainingInput {
  symbol: string;
  timeframe: string;
  tickSize: number;
  asOfCloseTime: number;
  seriesByTimeframe: Readonly<Record<string, readonly Candle[]>>;
}

export interface FourTabTrainingBuild {
  snapshot: FourTabAnalysisSnapshot;
  protectedComplete: boolean;
  mtfComplete: boolean;
}

function appTimeframe(value: string): Timeframe | null {
  return timeframes.includes(value as Timeframe) ? value as Timeframe : null;
}

function toKlines(candles: readonly Candle[]): BinanceFuturesKline[] {
  return candles.map((candle) => ({
    openTime: candle.openTime,
    closeTime: candle.closeTime,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume,
    isClosed: candle.closed,
  }));
}

function displayDecimals(tickSize: number): number {
  const text = tickSize.toString().toLowerCase();
  if (text.includes("e-")) return Number(text.split("e-")[1] ?? 0);
  return text.includes(".") ? (text.split(".")[1]?.length ?? 0) : 0;
}

function currentPivot(
  symbol: string,
  dailySeries: readonly Candle[],
  asOfCloseTime: number,
): DailyPivotRecord | null {
  const effectiveFromMs = Number(getBinanceDailyPeriodId(asOfCloseTime));
  const effectivePeriodId = String(effectiveFromMs);
  const referencePeriodId = String(effectiveFromMs - BINANCE_DAILY_PERIOD_MS);
  const bars: DailyBar[] = dailySeries.map((candle) => ({
    symbol,
    venue: "BINANCE",
    assetClass: "crypto",
    resolution: "D",
    periodId: getBinanceDailyPeriodId(candle.openTime),
    startTimeMs: candle.openTime,
    endTimeMs: candle.closeTime,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
    volume: candle.volume,
    isComplete: candle.closed && candle.closeTime <= asOfCloseTime,
    sessionMode: "native",
    timezone: "UTC",
    closeSemantics: "last-trade",
  }));
  return buildCurrentDailyPivotRecords(bars, {
    effectivePeriodId,
    effectiveFromMs,
    referencePeriodId,
  })[0] ?? null;
}

function pivotExternalLevels(record: DailyPivotRecord | null): ConfluenceLevel[] {
  if (!record) return [];
  return Object.entries({
    p: record.p,
    r1: record.r1,
    r2: record.r2,
    r3: record.r3,
    s1: record.s1,
    s2: record.s2,
    s3: record.s3,
  }).map(([name, price]) => ({
    id: `pivot:${record.effectivePeriodId}:${name}`,
    source: "PIVOT",
    family: "GEOMETRY",
    priceMin: price,
    priceMax: price,
    strength: 1,
    timeframe: "1D",
    label: `Daily Pivot ${name.toUpperCase()}`,
  }));
}

function structureSnapshot(
  symbol: string,
  timeframe: string,
  role: "LOWER_TIMING" | "PRIMARY_THESIS" | "HIGHER_REGIME",
  candles: readonly Candle[],
  asOfCloseTime: number,
  tickSize: number,
) {
  if (!candles.length) return null;
  return analyzeStructure({ symbol, timeframe, timeframeRole: role, candles, asOfCloseTime, tickSize });
}

function buildCoverage(
  input: FourTabTrainingInput,
  primaryTimeframe: Timeframe,
): { coverage: DataCoverage; lowerCandles: readonly Candle[] } {
  const mtf = resolveMtfTimeframes(primaryTimeframe);
  const primarySeries = input.seriesByTimeframe[primaryTimeframe] ?? [];
  const lowerSeries = input.seriesByTimeframe[mtf.lower] ?? [];
  const higherSeries = input.seriesByTimeframe[mtf.higher] ?? [];
  const rows: MtfSnapshot<StructureSnapshot>[] = [
    {
      timeframe: mtf.lower,
      role: "LOWER_TIMING",
      snapshot: structureSnapshot(input.symbol, mtf.lower, "LOWER_TIMING", lowerSeries, input.asOfCloseTime, input.tickSize),
    },
    {
      timeframe: primaryTimeframe,
      role: "PRIMARY_THESIS",
      snapshot: structureSnapshot(input.symbol, primaryTimeframe, "PRIMARY_THESIS", primarySeries, input.asOfCloseTime, input.tickSize),
    },
    {
      timeframe: mtf.higher,
      role: "HIGHER_REGIME",
      snapshot: structureSnapshot(input.symbol, mtf.higher, "HIGHER_REGIME", higherSeries, input.asOfCloseTime, input.tickSize),
    },
  ];
  const resolved = resolveMtfCoverage(rows, primaryTimeframe);
  const primaryDirection = structureDirection(resolved.primarySnapshot?.payload);
  const roleContext = buildMtfStructureRoleContext(
    primaryDirection,
    resolved.lowerSnapshot?.payload,
    resolved.higherSnapshot?.payload,
  );
  return {
    lowerCandles: lowerSeries,
    coverage: {
      ...resolved.coverage,
      mtfContext: {
        lowerTiming: resolved.lowerSnapshot && roleContext.lowerTiming !== "NEUTRAL" ? "AVAILABLE" : "MISSING",
        higherRegime: resolved.higherSnapshot && roleContext.higherRegime !== "NEUTRAL" ? "AVAILABLE" : "MISSING",
        counterTrend: roleContext.counterTrend,
      },
    },
  };
}

function buildIchimoku(
  input: FourTabTrainingInput,
  primaryTimeframe: Timeframe,
  pivot: DailyPivotRecord | null,
): IchimokuAnalysisSnapshot | null {
  const mtf = resolveMtfTimeframes(primaryTimeframe);
  const manager = new MultiTimeframeIchimokuManager({ version: "1.1.0" });
  const seeds: Parameters<MultiTimeframeIchimokuManager["seedMany"]>[1][number][] = [];
  const seen = new Set<string>();
  for (const timeframe of [mtf.lower, mtf.higher, primaryTimeframe]) {
    if (seen.has(timeframe)) continue;
    seen.add(timeframe);
    const series = input.seriesByTimeframe[timeframe] ?? [];
    if (!series.length) continue;
    const candles = toKlines(series).map((candle) => spiderCandleFromBinance(
      candle,
      input.symbol,
      timeframe as IchimokuTimeframe,
      input.asOfCloseTime,
    ));
    seeds.push({
      timeframe: timeframe as IchimokuTimeframe,
      candles,
      tickSize: input.tickSize,
      ...(timeframe === primaryTimeframe ? { externalLevels: pivotExternalLevels(pivot) } : {}),
    });
  }
  if (!seeds.some((seed) => seed.timeframe === primaryTimeframe)) return null;
  const snapshot = manager.seedMany(input.symbol, seeds).get(primaryTimeframe as IchimokuTimeframe) ?? null;
  return snapshot?.dataQuality.ichimokuReady ? snapshot : null;
}

export function buildFourTabTrainingSnapshot(input: FourTabTrainingInput): FourTabTrainingBuild | null {
  const primaryTimeframe = appTimeframe(input.timeframe);
  if (!primaryTimeframe || !input.symbol.trim() || !Number.isFinite(input.tickSize) || input.tickSize <= 0) return null;
  const primarySeries = input.seriesByTimeframe[primaryTimeframe] ?? [];
  if (!primarySeries.length) return null;

  const dailySeries = input.seriesByTimeframe["1D"] ?? (primaryTimeframe === "1D" ? primarySeries : []);
  const pivot = currentPivot(input.symbol, dailySeries, input.asOfCloseTime);
  const ichimoku = buildIchimoku(input, primaryTimeframe, pivot);
  const primaryKlines = toKlines(primarySeries);
  const fib = autoFibEngine.evaluate({
    instrument: {
      symbol: input.symbol,
      tickSize: input.tickSize,
      displayDecimals: displayDecimals(input.tickSize),
    },
    timeframe: primaryTimeframe,
    candles: primarySeries.map((candle) => ({
      time: candle.openTime,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      isClosed: candle.closed,
    })),
    profile: defaultProfile(),
    structuralProfile: defaultStructuralProfile("standard", primaryTimeframe),
    input: "wick",
    inputDetectionMode: "source-native",
    orientation: "movement-direction",
    completionPolicy: nextOppositeStructuralPoint,
    currentBarPolicy: "closed-bars-only",
    ratios: DEFAULT_FIB_RATIOS,
  }).snapshot;
  const ichimokuLevels = ichimoku
    ? [ichimoku.ichimoku.tenkanRaw.at(-1), ichimoku.ichimoku.kijunRaw.at(-1)]
      .filter((price): price is number => Number.isFinite(price))
    : [];
  const trendline = buildTrendlineAnalysis({
    symbol: input.symbol,
    timeframe: primaryTimeframe,
    tickSize: input.tickSize,
    klines: primaryKlines,
    pivotRecord: pivot ?? undefined,
    ichimokuLevels,
    drawingInput: "WICK",
  }).output;
  const { coverage, lowerCandles } = buildCoverage(input, primaryTimeframe);
  const snapshot = new FourTabAnalysisOrchestrator().analyze(
    {
      symbol: input.symbol,
      timeframe: primaryTimeframe,
      timeframeRole: "PRIMARY_THESIS",
      candles: primarySeries,
      asOfCloseTime: input.asOfCloseTime,
      tickSize: input.tickSize,
    },
    { fib, pivot, trendline, ichimoku, lowerCandles },
    undefined,
    coverage,
  );
  const protectedComplete = ["AUTO_FIB", "PIVOT", "AUTO_TRENDLINE", "ICHIMOKU"]
    .every((engineId) => Boolean(snapshot.engineSnapshotIds[engineId]));
  const mtfComplete = coverage.mtfContext?.lowerTiming === "AVAILABLE"
    && coverage.mtfContext.higherRegime === "AVAILABLE";
  return { snapshot, protectedComplete, mtfComplete };
}
