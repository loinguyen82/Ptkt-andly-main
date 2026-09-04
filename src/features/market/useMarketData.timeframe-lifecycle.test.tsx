// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesContract, BinanceFuturesKline } from "@/api/binanceFutures";
import { useMarketData } from "./useMarketData";
import { marketDataStore } from "./market-data-store";
import { liveMarketStore } from "./live-market-store";
import { resetSharedFuturesKlineRequests } from "./shared-kline-request";

const api = vi.hoisted(() => ({
  fetchFuturesKlines: vi.fn(),
  fetchHistoricalFuturesKlines: vi.fn(),
  fetchFuturesTicker: vi.fn(),
  fetchFuturesPremiumIndex: vi.fn(),
  fetchFuturesOpenInterest: vi.fn(),
  fetchFuturesLongShortRatio: vi.fn(),
  fetchFuturesRunningKline: vi.fn(),
}));

vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  ...api,
}));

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
  tickSize: 0.1,
  pricePrecision: 1,
  quantityPrecision: 3,
};

const candle: BinanceFuturesKline = {
  openTime: 0,
  closeTime: 59_999,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed: true,
};

function setupSuccessfulMarket() {
  api.fetchFuturesKlines.mockResolvedValue([candle]);
  api.fetchHistoricalFuturesKlines.mockResolvedValue([]);
  api.fetchFuturesTicker.mockResolvedValue({
    apiSymbol: "BTCUSDT",
    lastPrice: 100,
    priceChangePercent: 1,
    highPrice: 101,
    lowPrice: 99,
    quoteVolume: 10,
  });
  api.fetchFuturesPremiumIndex.mockResolvedValue({
    apiSymbol: "BTCUSDT",
    markPrice: 100,
    indexPrice: 100,
    lastFundingRate: 0.0001,
    nextFundingTime: 1,
    timestamp: 1,
  });
  api.fetchFuturesOpenInterest.mockResolvedValue({
    apiSymbol: "BTCUSDT",
    openInterest: 10,
    timestamp: 1,
  });
  api.fetchFuturesLongShortRatio.mockResolvedValue({
    apiSymbol: "BTCUSDT",
    longAccount: 0.5,
    shortAccount: 0.5,
    longShortRatio: 1,
    timestamp: 1,
  });
  api.fetchFuturesRunningKline.mockResolvedValue(undefined);
}

afterEach(() => {
  cleanup();
  Object.values(api).forEach((mock) => mock.mockReset());
  marketDataStore.reset();
  liveMarketStore.reset();
  resetSharedFuturesKlineRequests();
  vi.unstubAllGlobals();
});

describe("useMarketData timeframe lifecycle", () => {
  it("keeps symbol-level supplemental requests stable when only the timeframe changes", async () => {
    setupSuccessfulMarket();
    vi.stubGlobal("WebSocket", undefined);

    const { result, rerender, unmount } = renderHook(
      ({ timeframe }: { timeframe: "4H" | "1H" }) => useMarketData(contract, timeframe),
      { initialProps: { timeframe: "4H" as const } },
    );

    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    await waitFor(() => expect(result.current.premiumIndex?.markPrice).toBe(100));
    const supplementalCalls = {
      premium: api.fetchFuturesPremiumIndex.mock.calls.length,
      openInterest: api.fetchFuturesOpenInterest.mock.calls.length,
      longShort: api.fetchFuturesLongShortRatio.mock.calls.length,
    };

    await act(async () => {
      rerender({ timeframe: "1H" });
    });
    await waitFor(() => expect(result.current.marketLoading).toBe(false));

    expect(api.fetchFuturesPremiumIndex).toHaveBeenCalledTimes(supplementalCalls.premium);
    expect(api.fetchFuturesOpenInterest).toHaveBeenCalledTimes(supplementalCalls.openInterest);
    expect(api.fetchFuturesLongShortRatio).toHaveBeenCalledTimes(supplementalCalls.longShort);
    expect(api.fetchFuturesKlines.mock.calls.some((call) => call[1] === "1h")).toBe(true);
    unmount();
  });
});
