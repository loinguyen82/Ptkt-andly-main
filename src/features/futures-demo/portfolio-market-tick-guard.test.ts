import { describe, expect, it } from "vitest";
import { LiveMarketStore } from "@/features/market/live-market-store";
import { shouldForwardPortfolioMarketTick } from "./portfolio-market-tick-guard";

const ticker = (apiSymbol: string, lastPrice: number) => ({
  apiSymbol,
  lastPrice,
  priceChangePercent: 1,
  highPrice: lastPrice + 1,
  lowPrice: lastPrice - 1,
  quoteVolume: 100,
});

describe("portfolio market tick guard", () => {
  it("allows a fallback mark before a live ticker exists", () => {
    const store = new LiveMarketStore();
    expect(shouldForwardPortfolioMarketTick("BTCUSDT", 100, store)).toBe(true);
  });

  it("allows the authoritative live mark", () => {
    const store = new LiveMarketStore();
    store.publishTicker(ticker("BTCUSDT", 101), 20);
    expect(shouldForwardPortfolioMarketTick("btcusdt", 101, store)).toBe(true);
  });

  it("rejects a confirmed-close mark that differs from a newer live tick", () => {
    const store = new LiveMarketStore();
    store.publishTicker(ticker("BTCUSDT", 101), 20);
    expect(shouldForwardPortfolioMarketTick("BTCUSDT", 100, store)).toBe(false);
  });

  it("rejects invalid marks before they reach the execution engine", () => {
    const store = new LiveMarketStore();
    expect(shouldForwardPortfolioMarketTick("BTCUSDT", Number.NaN, store)).toBe(false);
    expect(shouldForwardPortfolioMarketTick("", 100, store)).toBe(false);
  });
});
