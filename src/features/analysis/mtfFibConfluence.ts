import type { BinanceFuturesKline } from "@/api/binanceFutures";
import {
  autoFibEngine,
  defaultProfile,
  defaultStructuralProfile,
  DEFAULT_FIB_RATIOS,
  nextOppositeStructuralPoint,
  type AnalysisType,
  type AutoFibSnapshot,
  type PriceInput,
} from "@/auto-fib";
import type { ConfluenceSourceLevel } from "@/confluence";
import type { Timeframe } from "@/data/tradingData";
import { timeframeToMs } from "@/spidertrend-ichimoku/mtf/timeframe";

export interface MtfFibInstrument {
  symbol: string;
  tickSize: number;
  displayDecimals: number;
}

export interface MtfFibSeries {
  timeframe: Timeframe;
  candles: readonly BinanceFuturesKline[];
}

export function otherTimeframeFibSnapshotSources(
  snapshot: AutoFibSnapshot | null,
  primaryTimeframe: Timeframe,
): ConfluenceSourceLevel[] {
  if (!snapshot || snapshot.timeframe === primaryTimeframe) return [];
  return snapshot.levels
    .filter((level) => Number.isFinite(level.rawPrice) && level.rawPrice > 0)
    .map((level) => ({
      source: "other-timeframe-fib" as const,
      timeframe: snapshot.timeframe,
      price: level.rawPrice,
      strength: 1,
      referenceId: `${snapshot.snapshotId}:${level.ratio}`,
    }));
}

const BINANCE_WEEK_ANCHOR_MS = Date.UTC(1970, 0, 5);

/**
 * Infer the latest primary-timeframe close that could have existed when the
 * supplied MTF series were observed. This keeps lower-timeframe Fib evidence
 * from seeing bars that are later than the primary thesis candle.
 */
export function inferPrimaryFibCutoff(
  primaryTimeframe: Timeframe,
  series: readonly MtfFibSeries[],
): number | undefined {
  const latestClosed = series
    .flatMap((item) => item.candles.filter((candle) => candle.isClosed === true).map((candle) => candle.closeTime))
    .filter(Number.isFinite)
    .reduce<number | undefined>((latest, closeTime) => latest === undefined || closeTime > latest ? closeTime : latest, undefined);
  if (latestClosed === undefined) return undefined;

  const duration = timeframeToMs(primaryTimeframe);
  const exclusive = latestClosed + 1;
  const boundaryExclusive = primaryTimeframe === "1W"
    ? Math.floor((exclusive - BINANCE_WEEK_ANCHOR_MS) / duration) * duration + BINANCE_WEEK_ANCHOR_MS
    : Math.floor(exclusive / duration) * duration;
  return boundaryExclusive - 1;
}

export function evaluateMtfFibSnapshot(
  instrument: MtfFibInstrument,
  series: MtfFibSeries,
  asOfCloseTime: number,
  input: PriceInput,
  analysisType: AnalysisType = "standard",
): AutoFibSnapshot | null {
  const eligibleCandles = series.candles.filter(
    (candle) => candle.isClosed === true && candle.closeTime <= asOfCloseTime,
  );
  if (eligibleCandles.length === 0) return null;
  return autoFibEngine.evaluate({
    instrument,
    timeframe: series.timeframe,
    candles: eligibleCandles.map((candle) => ({
      time: candle.openTime,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      isClosed: true,
    })),
    profile: defaultProfile(analysisType),
    structuralProfile: defaultStructuralProfile(analysisType, series.timeframe),
    input,
    inputDetectionMode: "source-native",
    orientation: "endpoint-zero",
    completionPolicy: nextOppositeStructuralPoint,
    currentBarPolicy: "closed-bars-only",
    ratios: DEFAULT_FIB_RATIOS,
  }).snapshot;
}

/**
 * Materialize the policy's "other timeframe Fib" evidence from actual closed
 * MTF candles. This is intentionally independent of the primary Fib snapshot;
 * a primary level cannot reinforce itself under another label. All secondary
 * series are frozen to the inferred primary close to preserve replay truth.
 */
export function buildOtherTimeframeFibConfluenceSources(
  primaryTimeframe: Timeframe,
  instrument: MtfFibInstrument,
  series: readonly MtfFibSeries[],
  input: PriceInput = "wick",
  analysisType: AnalysisType = "standard",
): ConfluenceSourceLevel[] {
  const asOfCloseTime = inferPrimaryFibCutoff(primaryTimeframe, series);
  if (asOfCloseTime === undefined) return [];
  return series.flatMap((item) => {
    if (item.timeframe === primaryTimeframe) return [];
    const snapshot = evaluateMtfFibSnapshot(instrument, item, asOfCloseTime, input, analysisType);
    return otherTimeframeFibSnapshotSources(snapshot, primaryTimeframe);
  });
}
