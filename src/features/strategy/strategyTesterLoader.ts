import {
  BINANCE_REST_CLOSE_SAFETY_MARGIN_MS,
  fetchHistoricalFuturesKlines,
  type BinanceFuturesContract,
} from "@/api/binanceFutures";
import type { Candle } from "@/core/types";
import {
  binanceIntervalByTimeframe,
  timeframes,
  type Timeframe,
} from "@/data/tradingData";
import { resolveMtfTimeframes } from "@/features/market/mtf-timeframe-policy";
import {
  buildProtectedHistoricalFactFrames,
  type HistoricalFactFrameBuild,
} from "./historicalFactFrames";
import {
  runStrategyTester,
  type StrategyTesterConfig,
  type StrategyTesterResult,
} from "./strategyTester";
import { recordStrategyTesterSessionRun } from "./strategyTesterSession";

const TIMEFRAME_DURATION_MS: Readonly<Record<Timeframe, number>> = {
  "1M": 60_000,
  "5M": 5 * 60_000,
  "15M": 15 * 60_000,
  "30M": 30 * 60_000,
  "1H": 60 * 60_000,
  "2H": 2 * 60 * 60_000,
  "4H": 4 * 60 * 60_000,
  "6H": 6 * 60 * 60_000,
  "8H": 8 * 60 * 60_000,
  "12H": 12 * 60 * 60_000,
  "1D": 24 * 60 * 60_000,
  "1W": 7 * 24 * 60 * 60_000,
};

export const DEFAULT_STRATEGY_TESTER_BARS = 300;
export const MIN_STRATEGY_TESTER_BARS = 100;
export const MAX_STRATEGY_TESTER_BARS = 500;
export const DEFAULT_STRATEGY_TESTER_WARMUP_BARS = 64;
export const MAX_STRATEGY_TESTER_SERIES_BARS = 6_000;
export const DEFAULT_STRATEGY_TEST_WINDOW_PERCENT = 30;

export interface StrategyTesterLoadProgress {
  phase: "FETCHING" | "BUILDING_FACTS" | "READY";
  completedSeries: number;
  totalSeries: number;
  completedPages?: number;
  message: string;
}

export interface StrategyTesterDataRequest {
  contract: BinanceFuturesContract;
  timeframe: Timeframe;
  bars?: number;
  warmupBars?: number;
  endCutoff?: number;
  signal?: AbortSignal;
  onProgress?: (progress: StrategyTesterLoadProgress) => void;
}

export interface StrategyTesterDataLoad {
  seriesByTimeframe: Readonly<Record<string, readonly Candle[]>>;
  historical: HistoricalFactFrameBuild;
  startCutoff: number;
  endCutoff: number;
  fetchedStartTime: number;
}

export interface HistoricalStrategyTesterRun {
  data: StrategyTesterDataLoad;
  result: StrategyTesterResult;
  testStartCutoff: number;
}

function normalizedBars(value: number | undefined): number {
  const requested = value ?? DEFAULT_STRATEGY_TESTER_BARS;
  if (!Number.isSafeInteger(requested) || requested < MIN_STRATEGY_TESTER_BARS || requested > MAX_STRATEGY_TESTER_BARS) {
    throw new Error(`Strategy Tester depth must be ${MIN_STRATEGY_TESTER_BARS}-${MAX_STRATEGY_TESTER_BARS} candles`);
  }
  return requested;
}

function safeWarmupBars(value: number | undefined): number {
  const requested = value ?? DEFAULT_STRATEGY_TESTER_WARMUP_BARS;
  if (!Number.isSafeInteger(requested) || requested < 64) return DEFAULT_STRATEGY_TESTER_WARMUP_BARS;
  return Math.min(128, requested);
}

function normalizeCutoff(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Strategy Tester endCutoff is invalid");
  return value;
}

function normalizedTestWindowPercent(value: number | undefined): number {
  const requested = value ?? DEFAULT_STRATEGY_TEST_WINDOW_PERCENT;
  if (!Number.isFinite(requested) || requested <= 0 || requested > 100) {
    throw new Error("Strategy Tester test window percent must be greater than 0 and at most 100");
  }
  return requested;
}

function candleSeriesFromKlines(
  klines: readonly { openTime: number; closeTime: number; open: number; high: number; low: number; close: number; volume: number; isClosed?: boolean }[],
): readonly Candle[] {
  return Object.freeze(klines.map((kline) => Object.freeze({
    openTime: kline.openTime,
    closeTime: kline.closeTime,
    open: kline.open,
    high: kline.high,
    low: kline.low,
    close: kline.close,
    volume: kline.volume,
    closed: kline.isClosed !== false,
  })));
}

function assertUsableContract(contract: BinanceFuturesContract): void {
  if (!contract.apiSymbol.trim()) throw new Error("Strategy Tester contract symbol is required");
  if (!Number.isFinite(contract.tickSize) || contract.tickSize <= 0) throw new Error("Strategy Tester contract tick size is invalid");
}

export function strategyTesterTimeframeSupported(timeframe: Timeframe): boolean {
  const mtf = resolveMtfTimeframes(timeframe);
  return mtf.lower !== timeframe && mtf.higher !== timeframe;
}

export const STRATEGY_TESTER_TIMEFRAMES: readonly Timeframe[] = Object.freeze(
  timeframes.filter(strategyTesterTimeframeSupported),
);

function uniqueTimeframes(primary: Timeframe): Timeframe[] {
  if (!strategyTesterTimeframeSupported(primary)) {
    throw new Error(`Strategy Tester cannot build independent lower/higher MTF roles for ${primary}`);
  }
  const mtf = resolveMtfTimeframes(primary);
  const required = [mtf.lower, primary, mtf.higher];
  if (primary !== "1D" && !required.includes("1D")) required.push("1D");
  return [...new Set<Timeframe>(required)];
}

function assertSeriesBudget(timeframe: Timeframe, startTime: number, endTime: number): void {
  const estimatedBars = Math.ceil(Math.max(0, endTime - startTime) / TIMEFRAME_DURATION_MS[timeframe]) + 2;
  if (estimatedBars > MAX_STRATEGY_TESTER_SERIES_BARS) {
    throw new Error(`Strategy Tester would load about ${estimatedBars} ${timeframe} candles; limit is ${MAX_STRATEGY_TESTER_SERIES_BARS}`);
  }
}

function testStartFromFrames(data: StrategyTesterDataLoad, testWindowPercent: number): number {
  const cutoffs = data.historical.frames
    .map((frame) => frame.candleCutoff)
    .filter((cutoff) => cutoff >= data.startCutoff && cutoff <= data.endCutoff);
  if (cutoffs.length === 0) {
    throw new Error("Strategy Tester has no protected complete fact frame in this window");
  }
  const startIndex = Math.min(
    cutoffs.length - 1,
    Math.max(0, Math.floor(cutoffs.length * (1 - testWindowPercent / 100))),
  );
  return cutoffs[startIndex]!;
}

/**
 * Loads one bounded calendar window for the primary/lower/higher protected
 * analysis series. Daily history is fetched farther back when needed by the
 * protected Pivot/Four-Tab stack. Unsupported edge MTF roles fail closed.
 */
export async function loadHistoricalStrategyData(
  request: StrategyTesterDataRequest,
): Promise<StrategyTesterDataLoad> {
  assertUsableContract(request.contract);
  const bars = normalizedBars(request.bars);
  const warmupBars = safeWarmupBars(request.warmupBars);
  const primaryDuration = TIMEFRAME_DURATION_MS[request.timeframe];
  const endCutoff = normalizeCutoff(
    request.endCutoff,
    Date.now() - BINANCE_REST_CLOSE_SAFETY_MARGIN_MS,
  );
  const startCutoff = Math.max(
    1,
    endCutoff - Math.max(1, bars - 1) * primaryDuration,
  );
  const mtf = resolveMtfTimeframes(request.timeframe);
  const warmupSpan = Math.max(
    warmupBars * primaryDuration,
    warmupBars * TIMEFRAME_DURATION_MS[mtf.lower],
    warmupBars * TIMEFRAME_DURATION_MS[mtf.higher],
  );
  const fetchedStartTime = Math.max(0, startCutoff - warmupSpan);
  const dailyStartTime = Math.max(
    0,
    Math.min(fetchedStartTime, startCutoff - warmupBars * TIMEFRAME_DURATION_MS["1D"]),
  );
  const requiredTimeframes = uniqueTimeframes(request.timeframe);
  const seriesByTimeframe: Record<string, readonly Candle[]> = {};
  let completedSeries = 0;
  let completedPages = 0;

  for (const timeframe of requiredTimeframes) {
    assertSeriesBudget(timeframe, timeframe === "1D" ? dailyStartTime : fetchedStartTime, endCutoff);
  }

  request.onProgress?.({
    phase: "FETCHING",
    completedSeries: 0,
    totalSeries: requiredTimeframes.length,
    completedPages: 0,
    message: `Đang tải dữ liệu ${request.contract.displaySymbol} · ${request.timeframe}…`,
  });

  await Promise.all(requiredTimeframes.map(async (timeframe) => {
    const seriesStartTime = timeframe === "1D" ? dailyStartTime : fetchedStartTime;
    const klines = await fetchHistoricalFuturesKlines({
      apiSymbol: request.contract.apiSymbol,
      interval: binanceIntervalByTimeframe[timeframe],
      startTime: seriesStartTime,
      endTime: endCutoff,
      limit: 1_500,
      signal: request.signal,
      onPage: (count) => {
        completedPages += 1;
        request.onProgress?.({
          phase: "FETCHING",
          completedSeries,
          totalSeries: requiredTimeframes.length,
          completedPages,
          message: `Đã tải ${count.toLocaleString("en-US")} nến · ${timeframe}`,
        });
      },
    });
    seriesByTimeframe[timeframe] = candleSeriesFromKlines(klines);
    completedSeries += 1;
    request.onProgress?.({
      phase: "FETCHING",
      completedSeries,
      totalSeries: requiredTimeframes.length,
      completedPages,
      message: `Hoàn tất ${timeframe} (${klines.length.toLocaleString("en-US")} nến)`,
    });
  }));

  request.onProgress?.({
    phase: "BUILDING_FACTS",
    completedSeries,
    totalSeries: requiredTimeframes.length,
    completedPages,
    message: `Đang dựng snapshot lịch sử bảo vệ · ${bars} nến test…`,
  });

  const historical = buildProtectedHistoricalFactFrames({
    symbol: request.contract.apiSymbol,
    timeframe: request.timeframe,
    tickSize: request.contract.tickSize,
    seriesByTimeframe,
    startCutoff,
    endCutoff,
  });

  if (historical.frames.length === 0) {
    throw new Error(
      `No protected Strategy Tester frames: unavailable=${historical.diagnostics.skippedUnavailable}, protected=${historical.diagnostics.skippedProtectedIncomplete}, mtf=${historical.diagnostics.skippedMtfIncomplete}`,
    );
  }

  request.onProgress?.({
    phase: "READY",
    completedSeries,
    totalSeries: requiredTimeframes.length,
    completedPages,
    message: `${historical.frames.length.toLocaleString("en-US")} cutoff đủ dữ liệu để replay`,
  });

  return {
    seriesByTimeframe: Object.freeze(seriesByTimeframe),
    historical,
    startCutoff,
    endCutoff,
    fetchedStartTime,
  };
}

export async function runHistoricalStrategyTester(
  config: StrategyTesterConfig,
  request: Omit<StrategyTesterDataRequest, "contract" | "timeframe"> & {
    contract: BinanceFuturesContract;
    timeframe: Timeframe;
    testWindowPercent?: number;
  },
): Promise<HistoricalStrategyTesterRun> {
  const requestedBars = normalizedBars(request.bars);
  const testWindowPercent = normalizedTestWindowPercent(request.testWindowPercent);
  const data = await loadHistoricalStrategyData({ ...request, bars: requestedBars });
  const testStartCutoff = testStartFromFrames(data, testWindowPercent);
  const result = runStrategyTester({
    ...config,
    symbol: request.contract.apiSymbol,
    timeframe: request.timeframe,
    testStartCutoff,
  }, data.historical.bars, data.historical.frames);
  recordStrategyTesterSessionRun({
    result,
    requestedBars,
    testWindowPercent,
  });
  return { data, result, testStartCutoff };
}