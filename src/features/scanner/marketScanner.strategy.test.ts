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
});
