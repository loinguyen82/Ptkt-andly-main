// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DashboardToolContent from "./DashboardToolContent";
import { liveMarketStore } from "@/features/market/live-market-store";

const observed = vi.hoisted(() => ({
  futuresMarks: [] as number[],
  marketVolumes: [] as Array<number | undefined>,
}));

vi.mock("./DashboardToolContent", () => ({
  default: (props: {
    activeTab: string;
    market: { ticker?: { quoteVolume: number } };
    futures: { markPrice: number };
  }) => {
    if (props.activeTab === "futures") observed.futuresMarks.push(props.futures.markPrice);
    if (props.activeTab === "market") observed.marketVolumes.push(props.market.ticker?.quoteVolume);
    return <div data-testid="dashboard-tool-content" />;
  },
}));

import LiveDashboardToolContent from "./LiveDashboardToolContent";

type Props = ComponentProps<typeof DashboardToolContent>;

function makeProps(activeTab: Props["activeTab"]): Props {
  return {
    activeTab,
    market: {
      pair: {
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
      },
      rsi: 50,
      macd: 0,
      ticker: { quoteVolume: 5 },
      classifyRsi: () => "neutral",
      ichimokuSnapshot: null,
    },
    scanner: {} as Props["scanner"],
    news: {} as Props["news"],
    futures: {
      apiSymbol: "BTCUSDT",
      displaySymbol: "BTC/USDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      markPrice: 100,
      pricePrecision: 2,
    },
    settings: {} as Props["settings"],
  };
}

beforeEach(() => {
  observed.futuresMarks.length = 0;
  observed.marketVolumes.length = 0;
  liveMarketStore.reset();
});

afterEach(() => {
  cleanup();
  liveMarketStore.reset();
});

describe("LiveDashboardToolContent", () => {
  it("keeps Futures live on price changes without rerendering for same-price ticker metadata churn", () => {
    render(<LiveDashboardToolContent {...makeProps("futures")} />);
    expect(observed.futuresMarks).toEqual([100]);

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
    expect(observed.futuresMarks).toEqual([100, 101]);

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

    expect(observed.futuresMarks).toEqual([100, 101]);
  });

  it("keeps Market subscribed to same-price 24h ticker updates", () => {
    render(<LiveDashboardToolContent {...makeProps("market")} />);
    expect(observed.marketVolumes).toEqual([5]);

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

    expect(observed.marketVolumes).toEqual([5, 10, 11]);
  });
});
