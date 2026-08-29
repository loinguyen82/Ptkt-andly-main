import {
  fetchFuturesKlines,
  type BinanceFuturesContract,
  type BinanceFuturesKline,
  type BinanceFuturesTicker,
} from "@/api/binanceFutures";
import { binanceIntervalByTimeframe, type Timeframe } from "@/data/tradingData";
import { averageVolume } from "@/features/analysis/marketAnalysis";
import { calculateMacd, calculateRsi } from "@/features/analysis/technicalIndicators";
import { analyzeTrendlineRuntime } from "@/features/analysis/trendlineRuntime";
import { autoTrendlineCandle, type Trendline } from "@/spidertrend-auto-trendline";
import {
  SCANNER_STRATEGY_FACTS,
  evaluateMultiTimeframeScannerStrategy,
  evaluateScannerStrategy,
  validateScannerStrategyScript,
  type ScannerStrategyProvenance,
} from "./scannerStrategy";
import {
  maxStrategyCandlesAgo,
  validateStrategyScript,
  type StrategyFactHistoryFrame,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "@/features/strategy/strategyScript";

export interface ScannerResult {
  symbol: string;
  timeframe: Timeframe;
  score: number;
  type: "LONG" | "SHORT";
  price: number;
  distancePercent: number;
  touches: number;
  confirmedReactions: number;
  rsi?: number | null;
  macd?: number | null;
  volumeRatio?: number;
  provenance?: ScannerStrategyProvenance;
  factHistory?: readonly StrategyFactHistoryFrame[];
  strategyEvaluation?: StrategyScriptEvaluation;
}

export interface MarketScanJob {
  contract: BinanceFuturesContract;
  timeframe: Timeframe;
}

export interface MarketScanSummary {
  results: ScannerResult[];
  completedJobs: number;
  failedJobs: number;
  totalJobs: number;
  skippedJobs: number;
  strategyRejectedJobs: number;
}

interface CacheEntry {
  value: ScannerResult | null;
  expiresAt: number;
}

export class MarketScannerCache {
  private readonly entries = new Map<string, CacheEntry>();

  get(key: string, now = Date.now()): ScannerResult | null | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: ScannerResult | null, ttlMs: number, now = Date.now()): void {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) return;
    this.entries.set(key, { value, expiresAt: now + ttlMs });
  }

  clear(): void {
    this.entries.clear();
  }
}

export type ScanJobRunner = (job: MarketScanJob, signal: AbortSignal) => Promise<ScannerResult | null>;

export interface RunMarketScanOptions {
  contracts: readonly BinanceFuturesContract[];
  signal: AbortSignal;
  scanTimeframes?: readonly Timeframe[];
  maxContracts?: number;
  maxJobs?: number;
  concurrency?: number;
  resultLimit?: number;
  cache?: MarketScannerCache;
  positiveTtlMs?: number;
  negativeTtlMs?: number;
  now?: () => number;
  onProgress?: (progress: number, completed: number, total: number) => void;
  runJob?: ScanJobRunner;
  strategyScript?: StrategyScript;
}

export const MARKET_SCANNER_MAX_CONTRACTS = 20;
export const MARKET_SCANNER_MAX_JOBS = 120;
export const MARKET_SCANNER_MAX_CONCURRENCY = 4;
export const DEFAULT_SCANNER_TIMEFRAMES: readonly Timeframe[] = ["15M", "1H", "4H", "1D"];

const cacheKey = (job: MarketScanJob) => `${job.contract.apiSymbol}:${job.timeframe}`;

function boundedInteger(value: number | undefined, fallback: number, maximum: number): number {
  const candidate = Math.trunc(value ?? fallback);
  return Math.min(maximum, Math.max(0, Number.isFinite(candidate) ? candidate : fallback));
}

export function rankScannerContracts(
  contracts: readonly BinanceFuturesContract[],
  tickers: readonly BinanceFuturesTicker[] = [],
  maximum = Number.POSITIVE_INFINITY,
): BinanceFuturesContract[] {
  const volumeBySymbol = new Map(tickers.map((ticker) => [ticker.apiSymbol, ticker.quoteVolume]));
  const eligible = contracts
    .filter((contract) => contract.quoteAsset === "USDT" && contract.marginAsset === "USDT")
    .slice()
    .sort((left, right) => {
      const leftVolume = volumeBySymbol.get(left.apiSymbol);
      const rightVolume = volumeBySymbol.get(right.apiSymbol);
      if (leftVolume !== undefined || rightVolume !== undefined) {
        const difference = (rightVolume ?? -1) - (leftVolume ?? -1);
        if (difference !== 0) return difference;
      }
      const leftOnboard = left.onboardDate > 0 ? left.onboardDate : Number.MAX_SAFE_INTEGER;
      const rightOnboard = right.onboardDate > 0 ? right.onboardDate : Number.MAX_SAFE_INTEGER;
      return leftOnboard - rightOnboard || left.apiSymbol.localeCompare(right.apiSymbol);
    });
  const requestedLimit = Number.isFinite(maximum) ? Math.max(0, Math.trunc(maximum)) : eligible.length;
  return eligible.slice(0, Math.min(eligible.length, requestedLimit));
}

const maximumDistanceByTimeframe: Record<Timeframe, number> = {
  "1M": 0.0015,
  "5M": 0.002,
  "15M": 0.003,
  "30M": 0.004,
  "1H": 0.005,
  "2H": 0.006,
  "4H": 0.008,
  "6H": 0.009,
  "8H": 0.01,
  "12H": 0.012,
  "1D": 0.015,
  "1W": 0.025,
};

interface ScannerCandidate {
  line: Trendline;
  price: number;
  distance: number;
  score: number;
  confirmedReactions: number;
}

function linePriceAt(line: Trendline, index: number): number {
  return line.geometry.scaleMode === "LINEAR"
    ? line.geometry.slope * index + line.geometry.intercept
    : Math.exp(line.geometry.slope * index + line.geometry.intercept);
}

export function selectScannerReactionCandidate(
  lines: readonly Trendline[],
  currentPrice: number,
  currentIndex: number,
  timeframe: Timeframe,
  minimumScore = 60,
): ScannerCandidate | null {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return null;
  const maximumDistance = maximumDistanceByTimeframe[timeframe];
  const candidates = lines.flatMap((line): ScannerCandidate[] => {
    if (!line.features.tradeEligible) return [];
    const price = linePriceAt(line, currentIndex);
    if (!Number.isFinite(price) || price <= 0) return [];

    const score = line.score?.totalScore ?? 0;
    const confirmedReactions = line.geometry.side === "LOWER" ? line.features.bounceUp : line.features.bounceDown;
    const distance = Math.abs(price - currentPrice) / currentPrice;
    const onExpectedSide = line.geometry.side === "LOWER" ? price < currentPrice : price > currentPrice;
    if (!onExpectedSide || score < minimumScore || confirmedReactions < 1 || distance > maximumDistance) return [];
    return [{ line, price, distance, score, confirmedReactions }];
  });

  return candidates.sort((left, right) =>
    right.score - left.score
    || right.confirmedReactions - left.confirmedReactions
    || left.distance - right.distance
    || left.line.id.localeCompare(right.line.id),
  )[0] ?? null;
}

function abortError(): DOMException {
  return new DOMException("Market scan cancelled", "AbortError");
}

export function scannerIndicatorFactHistory(
  candles: readonly BinanceFuturesKline[],
  timeframe: Timeframe,
  maximumOffset: number,
): StrategyFactHistoryFrame[] {
  if (!Number.isSafeInteger(maximumOffset) || maximumOffset <= 0) return [];
  const start = Math.max(0, candles.length - 1 - maximumOffset);
  return candles.slice(start, -1).map((target, relativeIndex) => {
    const targetIndex = start + relativeIndex;
    const prefix = candles.slice(0, targetIndex + 1);
    const baselineVolume = averageVolume(prefix.slice(0, -1));
    const volumeRatio = baselineVolume && baselineVolume > 0 ? target.volume / baselineVolume : undefined;
    return {
      timeframe,
      candleCutoff: target.closeTime,
      facts: {
        [SCANNER_STRATEGY_FACTS.rsi]: calculateRsi(prefix),
        [SCANNER_STRATEGY_FACTS.macd]: calculateMacd(prefix),
        [SCANNER_STRATEGY_FACTS.volumeRatio]: volumeRatio,
      },
    };
  });
}

export function createDefaultScanJobRunner(strategyScript?: StrategyScript): ScanJobRunner {
  const maximumOffset = strategyScript ? maxStrategyCandlesAgo(strategyScript) : 0;
  return async ({ contract, timeframe }, signal) => {
    const candles = await fetchFuturesKlines(
      contract.apiSymbol,
      binanceIntervalByTimeframe[timeframe],
      180,
      { signal },
    );
    if (signal.aborted) throw abortError();
    if (candles.length < 3) return null;

    const output = analyzeTrendlineRuntime({ input: {
      symbol: contract.displaySymbol,
      timeframe,
      candles: candles.map((candle) => autoTrendlineCandle(candle)),
      tickSize: contract.tickSize,
      drawingInput: "WICK",
    } });
    const lastCandle = candles.at(-1)!;
    const candidate = selectScannerReactionCandidate(output.mostRelevantLines, lastCandle.close, candles.length - 1, timeframe);
    if (!candidate) return null;

    const baselineVolume = averageVolume(candles.slice(0, -1));
    const volumeRatio = baselineVolume && baselineVolume > 0
      ? lastCandle.volume / baselineVolume
      : undefined;

    return {
      symbol: contract.displaySymbol,
      timeframe,
      score: Math.round(Math.min(100, Math.max(0, candidate.score))),
      type: candidate.line.geometry.side === "LOWER" ? "LONG" : "SHORT",
      price: Number((Math.round(candidate.price / contract.tickSize) * contract.tickSize).toPrecision(15)),
      distancePercent: candidate.distance * 100,
      touches: candidate.line.features.hits,
      confirmedReactions: candidate.confirmedReactions,
      rsi: calculateRsi(candles),
      macd: calculateMacd(candles),
      ...(volumeRatio !== undefined && Number.isFinite(volumeRatio) ? { volumeRatio } : {}),
      ...(maximumOffset > 0 ? { factHistory: scannerIndicatorFactHistory(candles, timeframe, maximumOffset) } : {}),
      provenance: {
        candleCutoff: lastCandle.closeTime,
        snapshotIds: [output.snapshotId],
      },
    };
  };
}

export async function runMarketScan(options: RunMarketScanOptions): Promise<MarketScanSummary> {
  if (options.strategyScript) {
    const scriptIssues = [
      ...validateStrategyScript(options.strategyScript),
      ...validateScannerStrategyScript(options.strategyScript),
    ];
    if (scriptIssues.length > 0) {
      throw new Error(`Invalid scanner strategy script: ${[...new Set(scriptIssues)].join(", ")}`);
    }
  }

  const scanTimeframes = options.scanTimeframes ?? DEFAULT_SCANNER_TIMEFRAMES;
  const contractLimit = boundedInteger(options.maxContracts, MARKET_SCANNER_MAX_CONTRACTS, MARKET_SCANNER_MAX_CONTRACTS);
  const jobLimit = boundedInteger(options.maxJobs, MARKET_SCANNER_MAX_JOBS, MARKET_SCANNER_MAX_JOBS);
  const candidateJobs = options.contracts
    .slice(0, contractLimit)
    .flatMap((contract) => scanTimeframes.map((timeframe) => ({ contract, timeframe })));
  const jobs = candidateJobs.slice(0, jobLimit);
  const skippedJobs = candidateJobs.length - jobs.length;
  const totalJobs = jobs.length;
  if (options.signal.aborted) throw abortError();
  if (totalJobs === 0) {
    return {
      results: [],
      completedJobs: 0,
      failedJobs: 0,
      totalJobs: 0,
      skippedJobs,
      strategyRejectedJobs: 0,
    };
  }

  const concurrency = Math.min(totalJobs, Math.max(1, boundedInteger(options.concurrency, 3, MARKET_SCANNER_MAX_CONCURRENCY)));
  const resultLimit = Math.max(1, Math.trunc(options.resultLimit ?? 50));
  const positiveTtlMs = options.positiveTtlMs ?? 5 * 60_000;
  const negativeTtlMs = options.negativeTtlMs ?? 60_000;
  const now = options.now ?? Date.now;
  const runJob = options.runJob ?? createDefaultScanJobRunner(options.strategyScript);
  const results: ScannerResult[] = [];
  const multiTimeframeCandidates: ScannerResult[] = [];
  let cursor = 0;
  let completedJobs = 0;
  let failedJobs = 0;
  let strategyRejectedJobs = 0;

  const acceptResult = (result: ScannerResult) => {
    if (!options.strategyScript) {
      results.push(result);
      return;
    }

    if (options.strategyScript.timeframePolicy === "MULTI_TIMEFRAME") {
      multiTimeframeCandidates.push(result);
      return;
    }

    const evaluation = evaluateScannerStrategy(result, options.strategyScript);
    if (!evaluation?.ready) {
      strategyRejectedJobs += 1;
      return;
    }

    results.push({
      ...result,
      strategyEvaluation: evaluation,
    });
  };

  const worker = async () => {
    while (true) {
      if (options.signal.aborted) throw abortError();
      const index = cursor;
      cursor += 1;
      if (index >= jobs.length) return;
      const job = jobs[index];
      const key = cacheKey(job);

      try {
        const cached = options.cache?.get(key, now());
        if (cached !== undefined) {
          if (cached) acceptResult(cached);
          continue;
        }

        const result = await runJob(job, options.signal);
        if (options.signal.aborted) throw abortError();
        options.cache?.set(key, result, result ? positiveTtlMs : negativeTtlMs, now());
        if (result) acceptResult(result);
      } catch (error) {
        if (options.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) throw abortError();
        failedJobs += 1;
      } finally {
        completedJobs += 1;
        options.onProgress?.(Math.round((completedJobs / totalJobs) * 100), completedJobs, totalJobs);
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (options.strategyScript?.timeframePolicy === "MULTI_TIMEFRAME") {
    const bySymbol = new Map<string, ScannerResult[]>();
    for (const candidate of multiTimeframeCandidates) {
      const group = bySymbol.get(candidate.symbol) ?? [];
      group.push(candidate);
      bySymbol.set(candidate.symbol, group);
    }
    for (const candidates of bySymbol.values()) {
      const combined = evaluateMultiTimeframeScannerStrategy(candidates, options.strategyScript);
      if (!combined?.evaluation.ready) {
        strategyRejectedJobs += 1;
        continue;
      }
      results.push({
        ...combined.representative,
        strategyEvaluation: combined.evaluation,
      });
    }
  }

  const unique = new Map<string, ScannerResult>();
  for (const result of results) unique.set(`${result.symbol}:${result.timeframe}`, result);

  return {
    results: [...unique.values()]
      .sort((left, right) => right.score - left.score || left.symbol.localeCompare(right.symbol) || left.timeframe.localeCompare(right.timeframe))
      .slice(0, resultLimit),
    completedJobs,
    failedJobs,
    totalJobs,
    skippedJobs,
    strategyRejectedJobs,
  };
}
