// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesContract, BinanceFuturesKline } from "@/api/binanceFutures";
import {
  MTF_MARKET_MAX_AGE_MS,
  useMtfMarketData,
} from "./useMtfMarketData";
import {
  createMarketSeriesKey,
  marketDataStore,
} from "./market-data-store";

const api = vi.hoisted(() => ({ fetchFuturesKlines: vi.fn() }));

vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  fetchFuturesKlines: api.fetchFuturesKlines,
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

const closedCandle: BinanceFuturesKline = {
  openTime: 60_000,
  closeTime: 119_999,
  open: 100,
  high: 102,
  low: 99,
  close: 101,
  volume: 1,
  isClosed: true,
};

const timeframes = { lower: "15M", primary: "4H", higher: "1D" } as const;

afterEach(() => {
  api.fetchFuturesKlines.mockReset();
  marketDataStore.reset();
  vi.restoreAllMocks();
});

describe("MTF stale engine inputs", () => {
  it("removes retained candles after the freshness budget when a refresh fails", async () => {
    api.fetchFuturesKlines.mockResolvedValue([closedCandle]);
    const { result, unmount } = renderHook(() => useMtfMarketData(contract, timeframes));

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.lower).toEqual([closedCandle]);
    expect(result.current.primary).toEqual([closedCandle]);
    expect(result.current.higher).toEqual([closedCandle]);

    const refreshedAt = result.current.lastSuccessfulAt["1D"]!;
    vi.spyOn(Date, "now").mockReturnValue(refreshedAt + MTF_MARKET_MAX_AGE_MS + 1);
    api.fetchFuturesKlines.mockRejectedValue(new Error("exchange refresh failed"));

    await act(async () => {
      await marketDataStore.ensureHistory(
        createMarketSeriesKey("BTCUSDT", "1d"),
        { limit: 500, forceRefresh: true },
      ).catch(() => undefined);
    });

    expect(result.current.lower).toEqual([]);
    expect(result.current.primary).toEqual([]);
    expect(result.current.higher).toEqual([]);
    expect(result.current.missing).toEqual(expect.arrayContaining(["15M", "4H", "1D"]));
    expect(result.current.lastSuccessfulAt["1D"]).toBe(refreshedAt);
    unmount();
  });
});
