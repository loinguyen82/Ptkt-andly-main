import { describe, expect, it } from "vitest";
import type { BinanceFuturesContract, BinanceFuturesTicker } from "@/api/binanceFutures";
import { sortContractsByTradingVolume } from "./useFuturesContracts";

function contract(apiSymbol: string, quoteAsset = "USDT", onboardDate = 1): BinanceFuturesContract {
  return {
    apiSymbol,
    displaySymbol: `${apiSymbol.replace(quoteAsset, "")}/${quoteAsset}`,
    pair: apiSymbol,
    baseAsset: apiSymbol.replace(quoteAsset, ""),
    quoteAsset,
    marginAsset: quoteAsset,
    contractType: "PERPETUAL",
    status: "TRADING",
    onboardDate,
    pricePrecision: 2,
    quantityPrecision: 3,
    tickSize: 0.01,
  };
}

function ticker(apiSymbol: string, quoteVolume: number): BinanceFuturesTicker {
  return {
    apiSymbol,
    lastPrice: 1,
    priceChangePercent: 0,
    highPrice: 1,
    lowPrice: 1,
    quoteVolume,
  };
}

describe("Futures contract volume ranking", () => {
  it("puts the most actively traded contracts first across the selector universe", () => {
    const ranked = sortContractsByTradingVolume(
      [contract("BTCUSDT"), contract("ETHUSDT"), contract("SOLUSDC", "USDC")],
      [ticker("BTCUSDT", 500), ticker("ETHUSDT", 900), ticker("SOLUSDC", 700)],
    );

    expect(ranked.map((item) => item.apiSymbol)).toEqual(["ETHUSDT", "SOLUSDC", "BTCUSDT"]);
  });

  it("keeps a deterministic fallback order when volume is missing", () => {
    const ranked = sortContractsByTradingVolume(
      [contract("NEWUSDT", "USDT", 20), contract("OLDUSDT", "USDT", 10)],
      [],
    );

    expect(ranked.map((item) => item.apiSymbol)).toEqual(["OLDUSDT", "NEWUSDT"]);
  });
});
