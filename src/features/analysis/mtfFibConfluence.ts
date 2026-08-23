import type { BinanceFuturesKline } from "@/api/binanceFutures";
import {
  autoFibEngine,
  defaultProfile,
  defaultStructuralProfile,
  DEFAULT_FIB_RATIOS,
  nextOppositeStructuralPoint,
  type AutoFibSnapshot,
} from "@/auto-fib";
import type { ConfluenceSourceLevel } from "@/confluence";
import type { Timeframe } from "@/data/tradingData";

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

function evaluateMtfFibSnapshot(
  instrument: MtfFibInstrument,
  series: MtfFibSeries,
): AutoFibSnapshot | null {
  if (series.candles.length === 0) return null;
  return autoFibEngine.evaluate({
    instrument,
    timeframe: series.timeframe,
    candles: series.candles.map((candle) => ({
      time: candle.openTime,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      isClosed: candle.isClosed === true,
    })),
    profile: defaultProfile(),
    structuralProfile: defaultStructuralProfile("standard", series.timeframe),
    input: "wick",
    inputDetectionMode: "source-native",
    orientation: "movement-direction",
    completionPolicy: nextOppositeStructuralPoint,
    currentBarPolicy: "closed-bars-only",
    ratios: DEFAULT_FIB_RATIOS,
  }).snapshot;
}

/**
 * Materialize the policy's "other timeframe Fib" evidence from actual closed
 * MTF candles. This is intentionally independent of the primary Fib snapshot;
 * a primary level cannot reinforce itself under another label.
 */
export function buildOtherTimeframeFibConfluenceSources(
  primaryTimeframe: Timeframe,
  instrument: MtfFibInstrument,
  series: readonly MtfFibSeries[],
): ConfluenceSourceLevel[] {
  return series.flatMap((item) => {
    if (item.timeframe === primaryTimeframe) return [];
    const snapshot = evaluateMtfFibSnapshot(instrument, item);
    return otherTimeframeFibSnapshotSources(snapshot, primaryTimeframe);
  });
}
