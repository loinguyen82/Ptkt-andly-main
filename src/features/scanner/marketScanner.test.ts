import { describe, expect, it, vi } from "vitest";
import type { BinanceFuturesContract, BinanceFuturesKline, BinanceFuturesTicker } from "@/api/binanceFutures";
import {
  DEFAULT_SCANNER_TIMEFRAMES,
  MARKET_SCANNER_MAX_JOBS,
  MarketScannerCache,
  rankScannerContracts,
  runMarketScan,
  scannerIndicatorFactHistory,
  selectScannerReactionCandidate,
  type ScannerResult,
} from "./marketScanner";
import type { Trendline, TrendlineSide } from "@/spidertrend-auto-trendline";

const contract: BinanceFuturesContract = {
  apiSymbol: "BTCUSDT",
  displaySymbol: "BTC/USDT",
  pair: "BTCUSDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  marginAsset: "USDT",
  contractType: "PERPETUAL",
  status: "TRADING",
  onboardDate: 0,
  pricePrecision: 2,
  quantityPrecision: 3,
  tickSize: 0.01,
};

const result = (timeframe: ScannerResult["timeframe"], score: number): ScannerResult => ({
  symbol: contract.displaySymbol,
  timeframe,
  score,
  type: "LONG",
  price: 65_000,
  distancePercent: 0.18,
  touches: 4,
  confirmedReactions: 2,
});

function contractWith(symbol: string, quoteAsset = "USDT", onboardDate = 1): BinanceFuturesContract {
  return {
    ...contract,
    apiSymbol: symbol,
    displaySymbol: `${symbol.replace(quoteAsset, "")}/${quoteAsset}`,
    pair: symbol,
    baseAsset: symbol.replace(quoteAsset, ""),
    quoteAsset,
    marginAsset: quoteAsset,
    onboardDate,
  };
}

function ticker(apiSymbol: string, quoteVolume: number): BinanceFuturesTicker {
  return { apiSymbol, lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume };
}

const line = (id: string, side: TrendlineSide, price: number, score: number, tradeEligible = true): Trendline => ({
  id,
  geometry: {
    id: `${id}:geometry`,
    side,
    anchorA: { id: `${id}:a`, index: 0, time: 1, price, side, segmentId: 0, confirmedAtIndex: 1 },
    anchorB: { id: `${id}:b`, index: 1, time: 2, price, side, segmentId: 0, confirmedAtIndex: 2 },
    scaleMode: "LINEAR",
    slope: 0,
    intercept: price,
  },
  features: {
    hits: 4,
    points: 3,
    points2x: 1,
    pointsHigh: 1,
    pointsLow: 1,
    pointsHigh2x: 1,
    pointsLow2x: 1,
    bounceUp: side === "LOWER" ? 2 : 0,
    bounceDown: side === "UPPER" ? 2 : 0,
    peaksUp: 1,
    peaksDown: 1,
    violations: 0,
    length: 10,
    seriesLength: 20,
    priceDev25: 0,
    priceDev50: 0,
    priceDev75: 0,
    rawPriceDev25: 0,
    rawPriceDev50: 0,
    rawPriceDev75: 0,
    currentDistance: 0,
    currentDistanceAtr: 1,
    tradeEligible,
    touches: [],
  },
  nomination: { lineId: id, ownerFormulaId: "test", ownerTrendSetId: "test", bestPercentile: 1, rawOwnerScore: score },
  semanticTrendSetId: "test",
  displayColor: "#fff",
  score: { totalScore: score, rejectionScore: score, touchScore: score, violationScore: 100, confluenceScore: 0, proximityScore: 100, reasons: [] },
  membership: { inAll: true, inMoreLines: true, inMostRelevant: true },
});

describe("market scanner engine", () => {
  it("ranks USDT contracts by volume and excludes non-USDT collateral", () => {
    const ranked = rankScannerContracts([
      contractWith("BTCUSDT", "USDT", 3),
      contractWith("ETHUSDT", "USDT", 2),
      contractWith("SOLUSDT", "USDT", 1),
      contractWith("BTCUSDC", "USDC", 0),
    ], [ticker("BTCUSDT", 100), ticker("ETHUSDT", 300), ticker("SOLUSDT", 200)], 2);

    expect(ranked.map((item) => item.apiSymbol)).toEqual(["ETHUSDT", "SOLUSDT"]);
  });

  it("uses a deterministic contract-age fallback when volume is unavailable", () => {
    const ranked = rankScannerContracts([
      contractWith("NEWUSDT", "USDT", 20),
      contractWith("OLDUSDT", "USDT", 10),
      contractWith("UNKNOWNUSDT", "USDT", 0),
    ], [], 3);

    expect(ranked.map((item) => item.apiSymbol)).toEqual(["OLDUSDT", "NEWUSDT", "UNKNOWNUSDT"]);
  });

  it("enforces the hard job budget even when callers request a larger scan", async () => {
    const contracts = Array.from({ length: 20 }, (_, index) => contractWith(`COIN${index}USDT`, "USDT", index + 1));
    const runJob = vi.fn().mockResolvedValue(null);
    const summary = await runMarketScan({
      contracts,
      scanTimeframes: [...DEFAULT_SCANNER_TIMEFRAMES, "5M", "30M", "2H", "6H"],
      maxContracts: 999,
      maxJobs: 999,
      concurrency: 999,
      signal: new AbortController().signal,
      runJob,
    });

    expect(summary.totalJobs).toBe(MARKET_SCANNER_MAX_JOBS);
    expect(summary.skippedJobs).toBeGreaterThan(0);
    expect(runJob).toHaveBeenCalledTimes(MARKET_SCANNER_MAX_JOBS);
  });

  it("keeps scanner candidates independent and only accepts confirmed levels on the expected side", () => {
    const candidate = selectScannerReactionCandidate([
      line("wrong-side", "UPPER", 99.8, 99),
      line("too-far", "UPPER", 101, 95),
      line("valid-long", "LOWER", 99.6, 72),
      line("weak", "LOWER", 99.9, 59),
    ], 100, 10, "1H");

    expect(candidate?.line.id).toBe("valid-long");
    expect(candidate?.confirmedReactions).toBe(2);
    expect(candidate?.distance).toBeCloseTo(0.004);
  });

  it("uses a wider proximity window for higher scanner timeframes", () => {
    const candidate = line("upper", "UPPER", 100.7, 75);
    expect(selectScannerReactionCandidate([candidate], 100, 10, "15M")).toBeNull();
    expect(selectScannerReactionCandidate([candidate], 100, 10, "4H")?.line.id).toBe("upper");
  });

  it("builds exact prior-candle indicator facts without including the current candle", () => {
    const candles: BinanceFuturesKline[] = Array.from({ length: 6 }, (_, index) => ({
      openTime: index * 100,
      closeTime: index * 100 + 99,
      open: 100 + index,
      high: 101 + index,
      low: 99 + index,
      close: 100.5 + index,
      volume: (index + 1) * 10,
      isClosed: true,
    }));
    const history = scannerIndicatorFactHistory(candles, "1H", 3);

    expect(history.map((frame) => frame.candleCutoff)).toEqual([
      candles[2].closeTime,
      candles[3].closeTime,
      candles[4].closeTime,
    ]);
    expect(history.every((frame) => frame.timeframe === "1H")).toBe(true);
    expect(history.map((frame) => frame.facts["scanner.volumeRatio"])).toEqual([2, 2, 2]);
    expect(history.some((frame) => frame.candleCutoff === candles[5].closeTime)).toBe(false);
    expect(scannerIndicatorFactHistory(candles, "1H", 0)).toEqual([]);
  });

  it("uses expiring positive and negative cache entries", async () => {
    const cache = new MarketScannerCache();
    cache.set("BTCUSDT:15M", result("15M", 90), 1_000, 100);
    cache.set("BTCUSDT:1H", null, 1_000, 100);
    const runJob = vi.fn();

    const summary = await runMarketScan({
      contracts: [contract],
      scanTimeframes: ["15M", "1H"],
      signal: new AbortController().signal,
      cache,
      now: () => 500,
      runJob,
    });

    expect(runJob).not.toHaveBeenCalled();
    expect(summary.results.map((item) => item.timeframe)).toEqual(["15M"]);
    expect(cache.get("BTCUSDT:15M", 1_101)).toBeUndefined();
  });

  it("bounds concurrency, survives partial failures, and reports complete progress", async () => {
    let active = 0;
    let maximumActive = 0;
    const progress: number[] = [];
    const scanTimeframes: readonly ScannerResult["timeframe"][] = ["15M", "30M", "1H", "2H", "4H", "1D"];

    const summary = await runMarketScan({
      contracts: [contract],
      scanTimeframes,
      signal: new AbortController().signal,
      concurrency: 2,
      onProgress: (value) => progress.push(value),
      runJob: async (job) => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        if (job.timeframe === "2H") throw new Error("rate limited");
        return result(job.timeframe, 70 + scanTimeframes.indexOf(job.timeframe));
      },
    });

    expect(maximumActive).toBeLessThanOrEqual(2);
    expect(summary.failedJobs).toBe(1);
    expect(summary.completedJobs).toBe(scanTimeframes.length);
    expect(summary.results).toHaveLength(scanTimeframes.length - 1);
    expect(summary.results[0].score).toBeGreaterThanOrEqual(summary.results.at(-1)!.score);
    expect(progress.at(-1)).toBe(100);
  });

  it("aborts work that is already in flight", async () => {
    const controller = new AbortController();
    const pending = runMarketScan({
      contracts: [contract],
      scanTimeframes: ["15M"],
      signal: controller.signal,
      runJob: (_job, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")), { once: true });
      }),
    });

    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});