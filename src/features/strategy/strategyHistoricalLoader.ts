import {
  fetchHistoricalFuturesKlines,
  type BinanceFuturesKline,
} from "@/api/binanceFutures";
import type { Candle } from "@/core/types";
import {
  binanceIntervalByTimeframe,
  type Timeframe,
} from "@/data/tradingData";
import { resolveMtfTimeframes } from "@/features/market/mtf-timeframe-policy";

const DAY_MS = 24 * 60 * 60_000;
const TIMEFRAME_MS: Readonly<Record<Timeframe, number>> = {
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
  "1D": DAY_MS,
  "1W": 7 * DAY_MS,
};

export const STRATEGY_TESTER_MIN_DEPTH_BARS = 30;
export const STRATEGY_TESTER_MAX_DEPTH_BARS = 500;
export const STRATEGY_TESTER_DEFAULT_WARMUP_BARS = 400;
export const STRATEGY_TESTER_MAX_SERIES_BARS = 6_000;

export interface StrategyHistoricalLoadProgress {
  timeframe: Timeframe;
  loadedBars: number;
  estimatedBars: number;
}

export interface StrategyHistoricalLoadRequest {
  apiSymbol: string;
  primaryTimeframe: Timeframe;
  depthBars: number;
  endTime?: number;
  warmupBars?: number;
  maxSeriesBars?: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
  onProgress?: (progress: StrategyHistoricalLoadProgress) => void;
}

export interface StrategyHistoricalPlan {
  primaryTimeframe: Timeframe;
  requiredTimeframes: readonly Timeframe[];
  loadStartTime: number;
  endTime: number;
  depthBars: number;
  warmupBars: number;
  estimatedBarsByTimeframe: Readonly<Record<string, number>>;
}

export interface StrategyHistoricalLoadResult extends StrategyHistoricalPlan {
  seriesByTimeframe: Readonly<Record<string, readonly Candle[]>>;
  testCutoffs: readonly number[];
  actualDepthBars: number;
}

function positiveSafeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} phải là số nguyên dương hợp lệ.`);
  return value;
}

function normalizedSymbol(value: string): string {
  const symbol = value.trim().toUpperCase();
  if (!symbol) throw new Error("Strategy Tester cần mã hợp đồng.");
  return symbol;
}

export function strategyTesterTimeframeSupported(timeframe: Timeframe): boolean {
  const mtf = resolveMtfTimeframes(timeframe);
  return mtf.lower !== timeframe && mtf.higher !== timeframe;
}

export function requiredStrategyHistoryTimeframes(primaryTimeframe: Timeframe): readonly Timeframe[] {
  if (!strategyTesterTimeframeSupported(primaryTimeframe)) {
    throw new Error(`Khung ${primaryTimeframe} chưa có đủ lower/higher role độc lập cho Strategy Tester.`);
  }
  const mtf = resolveMtfTimeframes(primaryTimeframe);
  return Object.freeze([...new Set<Timeframe>([
    primaryTimeframe,
    mtf.lower,
    mtf.higher,
    "1D",
  ])]);
}

export function buildStrategyHistoricalPlan(
  request: Pick<StrategyHistoricalLoadRequest, "primaryTimeframe" | "depthBars" | "endTime" | "warmupBars" | "maxSeriesBars">,
): StrategyHistoricalPlan {
  const depthBars = positiveSafeInteger(Math.trunc(request.depthBars), "Độ sâu backtest");
  if (depthBars < STRATEGY_TESTER_MIN_DEPTH_BARS || depthBars > STRATEGY_TESTER_MAX_DEPTH_BARS) {
    throw new Error(`Độ sâu backtest phải từ ${STRATEGY_TESTER_MIN_DEPTH_BARS} đến ${STRATEGY_TESTER_MAX_DEPTH_BARS} nến.`);
  }
  const warmupBars = positiveSafeInteger(
    Math.trunc(request.warmupBars ?? STRATEGY_TESTER_DEFAULT_WARMUP_BARS),
    "Số nến warm-up",
  );
  const maxSeriesBars = positiveSafeInteger(
    Math.trunc(request.maxSeriesBars ?? STRATEGY_TESTER_MAX_SERIES_BARS),
    "Giới hạn dữ liệu mỗi timeframe",
  );
  const endTime = Math.trunc(request.endTime ?? Date.now());
  positiveSafeInteger(endTime, "Mốc kết thúc lịch sử");

  const requiredTimeframes = requiredStrategyHistoryTimeframes(request.primaryTimeframe);
  const primaryDuration = TIMEFRAME_MS[request.primaryTimeframe];
  const requestedDuration = (depthBars + warmupBars + 2) * primaryDuration;
  if (!Number.isSafeInteger(requestedDuration) || requestedDuration <= 0) {
    throw new Error("Khoảng lịch sử Strategy Tester vượt giới hạn thời gian an toàn.");
  }
  const loadStartTime = Math.max(0, endTime - requestedDuration);
  const estimatedBarsByTimeframe: Record<string, number> = {};

  for (const timeframe of requiredTimeframes) {
    const estimated = Math.ceil((endTime - loadStartTime) / TIMEFRAME_MS[timeframe]) + 2;
    if (estimated > maxSeriesBars) {
      throw new Error(`Khoảng lịch sử cần khoảng ${estimated} nến ${timeframe}, vượt giới hạn ${maxSeriesBars}.`);
    }
    estimatedBarsByTimeframe[timeframe] = estimated;
  }

  return {
    primaryTimeframe: request.primaryTimeframe,
    requiredTimeframes,
    loadStartTime,
    endTime,
    depthBars,
    warmupBars,
    estimatedBarsByTimeframe: Object.freeze(estimatedBarsByTimeframe),
  };
}

function candleFromKline(kline: BinanceFuturesKline): Candle {
  return Object.freeze({
    openTime: kline.openTime,
    closeTime: kline.closeTime,
    open: kline.open,
    high: kline.high,
    low: kline.low,
    close: kline.close,
    volume: kline.volume,
    closed: true,
  });
}

export async function loadStrategyHistoricalSeries(
  request: StrategyHistoricalLoadRequest,
): Promise<StrategyHistoricalLoadResult> {
  const apiSymbol = normalizedSymbol(request.apiSymbol);
  const plan = buildStrategyHistoricalPlan(request);
  const seriesByTimeframe: Record<string, readonly Candle[]> = {};

  for (const timeframe of plan.requiredTimeframes) {
    const estimatedBars = plan.estimatedBarsByTimeframe[timeframe] ?? 0;
    const klines = await fetchHistoricalFuturesKlines({
      apiSymbol,
      interval: binanceIntervalByTimeframe[timeframe],
      startTime: plan.loadStartTime,
      endTime: plan.endTime,
      signal: request.signal,
      fetcher: request.fetcher,
      baseUrl: request.baseUrl,
      timeoutMs: request.timeoutMs,
      onPage: (loadedBars) => request.onProgress?.({ timeframe, loadedBars, estimatedBars }),
    });
    const candles = Object.freeze(klines.map(candleFromKline));
    seriesByTimeframe[timeframe] = candles;
    request.onProgress?.({ timeframe, loadedBars: candles.length, estimatedBars });
  }

  const primary = seriesByTimeframe[plan.primaryTimeframe] ?? [];
  if (primary.length < 2) {
    throw new Error(`Không đủ nến đóng ${plan.primaryTimeframe} để chạy Strategy Tester.`);
  }
  const actualDepthBars = Math.min(plan.depthBars, primary.length);
  const testBars = primary.slice(-actualDepthBars);
  if (testBars.length < STRATEGY_TESTER_MIN_DEPTH_BARS) {
    throw new Error(`Chỉ tải được ${testBars.length} nến ${plan.primaryTimeframe}; cần tối thiểu ${STRATEGY_TESTER_MIN_DEPTH_BARS}.`);
  }

  return {
    ...plan,
    seriesByTimeframe: Object.freeze(seriesByTimeframe),
    testCutoffs: Object.freeze(testBars.map((candle) => candle.closeTime)),
    actualDepthBars,
  };
}
