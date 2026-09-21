import { buildFourTabTrainingSnapshot } from "@/calibration/four-tab-training-builder";
import { confirmedCandles, type Candle } from "@/core/types";\nimport type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { StrategyFactFrame, StrategyReplayBar } from "./strategyTester";
import { fourTabBoundaryLifecycleFacts } from "./fourTabBoundaryLifecycle";
import { fourTabStrategyFacts, fourTabStrategySnapshotIds } from "./fourTabStrategyFacts";

export interface HistoricalFactFrameBuildInput {
  symbol: string;
  timeframe: string;
  tickSize: number;
  seriesByTimeframe: Readonly<Record<string, readonly Candle[]>>;
  startCutoff?: number;
  endCutoff?: number;
}

export interface HistoricalFactFrameDiagnostics {
  primaryClosedBars: number;
  candidateCutoffs: number;
  emittedFrames: number;
  skippedUnavailable: number;
  skippedProtectedIncomplete: number;
  skippedMtfIncomplete: number;
}

export interface HistoricalFactFrameBuild {
  bars: readonly StrategyReplayBar[];
  frames: readonly StrategyFactFrame[];
  /** Complete protected snapshots aligned 1:1 with frames by candle cutoff. */
  snapshots: readonly FourTabAnalysisSnapshot[];
  diagnostics: HistoricalFactFrameDiagnostics;
}

function validateCutoff(value: number | undefined, name: string): void {
  if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) {
    throw new Error(`${name} must be a positive safe integer`);
  }
}

function immutableClosedHistory(candles: readonly Candle[]): readonly Candle[] {
  let previousClose = -1;
  for (const candle of candles) {
    if (!candle.closed) continue;
    if (candle.closeTime <= previousClose) {
      throw new Error("Historical strategy candles must be strictly ordered by closeTime");
    }
    previousClose = candle.closeTime;
  }
  return Object.freeze(
    confirmedCandles(candles, Number.MAX_SAFE_INTEGER)
      .map((candle) => Object.freeze({ ...candle })),
  );
}

export function strategyHistoryThroughCutoff(
  seriesByTimeframe: Readonly<Record<string, readonly Candle[]>>,
  cutoff: number,
): Readonly<Record<string, readonly Candle[]>> {
  if (!Number.isSafeInteger(cutoff) || cutoff <= 0) throw new Error("Historical strategy cutoff must be a positive safe integer");
  return Object.freeze(Object.fromEntries(
    Object.entries(seriesByTimeframe)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([timeframe, candles]) => [
        timeframe,
        Object.freeze(confirmedCandles(candles, cutoff).map((candle) => Object.freeze({ ...candle }))),
      ] as const),
  ));
}

function replayBar(candle: Candle): StrategyReplayBar {
  return {
    openTime: candle.openTime,
    closeTime: candle.closeTime,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  };
}

/**
 * Rebuilds the protected Four-Tab snapshot at each primary closed-candle cutoff
 * and converts only complete protected+MTF snapshots into Strategy Tester facts.
 * Every auxiliary timeframe is sliced at the same cutoff before any engine runs,
 * so future candles cannot enter the historical evaluation path.
 */
export function buildProtectedHistoricalFactFrames(input: HistoricalFactFrameBuildInput): HistoricalFactFrameBuild {
  const symbol = input.symbol.trim();
  const timeframe = input.timeframe.trim();
  if (!symbol) throw new Error("Historical strategy symbol is required");
  if (!timeframe) throw new Error("Historical strategy timeframe is required");
  if (!Number.isFinite(input.tickSize) || input.tickSize <= 0) throw new Error("Historical strategy tickSize is invalid");
  validateCutoff(input.startCutoff, "startCutoff");
  validateCutoff(input.endCutoff, "endCutoff");
  if (input.startCutoff !== undefined && input.endCutoff !== undefined && input.startCutoff > input.endCutoff) {
    throw new Error("Historical strategy cutoff range is invalid");
  }

  const validatedSeries = Object.freeze(Object.fromEntries(
    Object.entries(input.seriesByTimeframe)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([seriesTimeframe, candles]) => [seriesTimeframe, immutableClosedHistory(candles)] as const),
  ));
  const primary = validatedSeries[timeframe] ?? [];
  const bars = Object.freeze(primary.map(replayBar));
  const candidateCandles = primary.filter((candle) =>
    (input.startCutoff === undefined || candle.closeTime >= input.startCutoff)
    && (input.endCutoff === undefined || candle.closeTime <= input.endCutoff),
  );

  const frames: StrategyFactFrame[] = [];
  const snapshots: FourTabAnalysisSnapshot[] = [];
  let skippedUnavailable = 0;
  let skippedProtectedIncomplete = 0;
  let skippedMtfIncomplete = 0;

  for (const candle of candidateCandles) {
    const cutoff = candle.closeTime;
    const seriesAtCutoff = strategyHistoryThroughCutoff(validatedSeries, cutoff);
    const built = buildFourTabTrainingSnapshot({
      symbol,
      timeframe,
      tickSize: input.tickSize,
      asOfCloseTime: cutoff,
      seriesByTimeframe: seriesAtCutoff,
    });
    if (!built) {
      skippedUnavailable += 1;
      continue;
    }
    if (built.snapshot.asOfCloseTime !== cutoff) {
      throw new Error("Historical strategy snapshot cutoff mismatch");
    }
    if (!built.protectedComplete) {
      skippedProtectedIncomplete += 1;
      continue;
    }
    if (!built.mtfComplete) {
      skippedMtfIncomplete += 1;
      continue;
    }

    const lifecycleFacts = fourTabBoundaryLifecycleFacts(
      built.snapshot,
      seriesAtCutoff[timeframe] ?? [],
    );
    frames.push({
      candleCutoff: cutoff,
      facts: fourTabStrategyFacts(built.snapshot, candle.close, lifecycleFacts),
      snapshotIds: fourTabStrategySnapshotIds(built.snapshot),
    });
    snapshots.push(built.snapshot);
  }

  return {
    bars,
    frames: Object.freeze(frames),
    snapshots: Object.freeze(snapshots),
    diagnostics: {
      primaryClosedBars: primary.length,
      candidateCutoffs: candidateCandles.length,
      emittedFrames: frames.length,
      skippedUnavailable,
      skippedProtectedIncomplete,
      skippedMtfIncomplete,
    },
  };
}
