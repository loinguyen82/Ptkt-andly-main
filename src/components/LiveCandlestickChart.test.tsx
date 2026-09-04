// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveMarketStore } from "@/features/market/live-market-store";
import type { TradingPair } from "@/data/tradingData";

const renderedPrices: number[] = [];

vi.mock("./CandlestickChart", () => ({
  default: ({ pair }: { pair: TradingPair }) => {
    renderedPrices.push(pair.currentPrice);
    return <div data-testid="chart" />;
  },
}));

import LiveCandlestickChart from "./LiveCandlestickChart";

const pair: TradingPair = {
  apiSymbol: "BTCUSDT",
  symbol: "BTC/USDT",
  name: "Bitcoin",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  currentPrice: 100,
  buyPrice: 100,
  sellPrice: 101,
  bullish: 50,
  bearish: 50,
  signal: "Neutral",
};

beforeEach(() => {
  renderedPrices.length = 0;
  liveMarketStore.reset();
});

afterEach(() => {
  cleanup();
  liveMarketStore.reset();
});

describe("LiveCandlestickChart", () => {
  it("rerenders for a new live price but ignores ticker-field churn at the same price", () => {
    render(
      <LiveCandlestickChart
        candles={[]}
        pair={pair}
        timeframe="4H"
        loading={false}
      />,
    );
    expect(renderedPrices).toEqual([100]);

    act(() => {
      liveMarketStore.publishTicker({
        apiSymbol: "BTCUSDT",
        lastPrice: 101,
        priceChangePercent: 1,
        highPrice: 102,
        lowPrice: 99,
        quoteVolume: 10,
      }, 10);
    });
    expect(renderedPrices).toEqual([100, 101]);

    act(() => {
      liveMarketStore.publishTicker({
        apiSymbol: "BTCUSDT",
        lastPrice: 101,
        priceChangePercent: 1.1,
        highPrice: 103,
        lowPrice: 99,
        quoteVolume: 11,
      }, 20);
    });

    expect(renderedPrices).toEqual([100, 101]);
  });
});
