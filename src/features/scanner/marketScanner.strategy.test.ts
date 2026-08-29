import { describe, expect, it, vi } from "vitest";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import type { StrategyScript } from "@/features/strategy/strategyScript";
import { MarketScannerCache, runMarketScan, type ScannerResult } from "./marketScanner";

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

const baseResult: ScannerResult = {
  symbol: "BTC/USDT",
  timeframe: "1H",
  score: 82,
  type: "LONG",
  price: 65_000,
  distancePercent: 0.2,
  touches: 4,
  confirmedReactions: 2,
  provenance: {
    candleCutoff: 1_800_000,
    snapshotIds: ["trendline:btc:1h:1800000"],
  },
};

function scoreScript(id: string, minimum: number): StrategyScript {
  return {
    version: 1,
    id,
    name: id,
    mode: "ALL",
    entrySide: "LONG",
    timeframePolicy: "PRIMARY",
    conditions: [{
      id: "scanner-score",
      label: `Scanner score >= ${minimum}`,
      fact: "scanner.score",
      operator: "GTE",
      value: minimum,
      required: true,
    }],
  };
}

function mtfScript(): StrategyScript {
  return {
    version: 1,
    id: "mtf-1h-4h",
    name: "MTF 1H + 4H",
    mode: "ALL",
    entrySide: "LONG",
    timeframePolicy: "MULTI_TIMEFRAME",
    conditions: [
      {
        id: "score-1h",
        label: "1H score >= 70",
        fact: "scanner.score",
        timeframe: "1H",
        operator: "GTE",
        value: 70,
        required: true,
      },
      {
        id: "score-4h",
        label: "4H score >= 65",
        fact: "scanner.score",
        timeframe: "4H",
        operator: "GTE",
        value: 65,
        required: true,
      },
    ],
  };
}

describe("market scanner Strategy Script integration", () => {
  it("evaluates cached scanner results after the base cache so scripts cannot contaminate cache state", async () => {
    const cache = new MarketScannerCache();
    const runJob = vi.fn().mockResolvedValue(baseResult);

    const accepted = await runMarketScan({
      contracts: [contract],
      scanTimeframes: ["1H"],
      signal: new AbortController().signal,
      cache,
      now: () => 100,
      runJob,
      strategyScript: scoreScript("accept-82", 80),
    });

    expect(accepted.results).toHaveLength(1);
    expect(accepted.results[0].strategyEvaluation?.ready).toBe(true);
    expect(accepted.results[0].strategyEvaluation?.context.snapshotIds).toEqual(["trendline:btc:1h:1800000"]);
    expect(accepted.results[0].strategyEvaluation?.scriptHash).toBeTruthy();
    expect(accepted.results[0].strategyEvaluation?.evaluationId).toBeTruthy();
    expect(accepted.strategyRejectedJobs).toBe(0);
    expect(runJob).toHaveBeenCalledTimes(1);

    const rejected = await runMarketScan({
      contracts: [contract],
      scanTimeframes: ["1H"],
      signal: new AbortController().signal,
      cache,
      now: () => 200,
      runJob,
      strategyScript: scoreScript("reject-82", 90),
    });

    expect(rejected.results).toHaveLength(0);
    expect(rejected.strategyRejectedJobs).toBe(1);
    expect(runJob).toHaveBeenCalledTimes(1);
  });

  it("fails closed when a strategy is requested but a scanner result has no candle/snapshot provenance", async () => {
    const withoutProvenance: ScannerResult = { ...baseResult, provenance: undefined };
    const summary = await runMarketScan({
      contracts: [contract],
      scanTimeframes: ["1H"],
      signal: new AbortController().signal,
      runJob: vi.fn().mockResolvedValue(withoutProvenance),
      strategyScript: scoreScript("needs-provenance", 70),
    });

    expect(summary.results).toEqual([]);
    expect(summary.strategyRejectedJobs).toBe(1);
    expect(summary.failedJobs).toBe(0);
  });

  it("combines timeframe jobs into one symbol result for MTF scripts", async () => {
    const runJob = vi.fn(async (job: { timeframe: "1H" | "4H" }) => (
      job.timeframe === "1H"
        ? baseResult
        : {
            ...baseResult,
            timeframe: "4H" as const,
            score: 74,
            price: 64_700,
            distancePercent: 0.6,
            provenance: {
              candleCutoff: 1_900_000,
              snapshotIds: ["trendline:btc:4h:1900000"],
            },
          }
    ));

    const summary = await runMarketScan({
      contracts: [contract],
      scanTimeframes: ["1H", "4H"],
      signal: new AbortController().signal,
      runJob,
      strategyScript: mtfScript(),
    });

    expect(runJob).toHaveBeenCalledTimes(2);
    expect(summary.results).toHaveLength(1);
    expect(summary.strategyRejectedJobs).toBe(0);
    expect(summary.results[0].timeframe).toBe("1H");
    expect(summary.results[0].strategyEvaluation?.context.timeframe).toBe("1H+4H");
    expect(summary.results[0].strategyEvaluation?.context.candleCutoff).toBe(1_900_000);
    expect(summary.results[0].strategyEvaluation?.context.snapshotIds).toEqual([
      "trendline:btc:1h:1800000",
      "trendline:btc:4h:1900000",
    ]);
  });

  it("rejects the whole symbol when one required MTF condition fails", async () => {
    const runJob = vi.fn(async (job: { timeframe: "1H" | "4H" }) => (
      job.timeframe === "1H"
        ? baseResult
        : {
            ...baseResult,
            timeframe: "4H" as const,
            score: 60,
            provenance: {
              candleCutoff: 1_900_000,
              snapshotIds: ["trendline:btc:4h:1900000"],
            },
          }
    ));

    const summary = await runMarketScan({
      contracts: [contract],
      scanTimeframes: ["1H", "4H"],
      signal: new AbortController().signal,
      runJob,
      strategyScript: mtfScript(),
    });

    expect(summary.results).toEqual([]);
    expect(summary.strategyRejectedJobs).toBe(1);
  });
});
