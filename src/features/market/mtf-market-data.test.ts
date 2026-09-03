// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesContract, BinanceFuturesKline } from "@/api/binanceFutures";
import {
  closedKlines,
  createMtfMarketIdentity,
  isMtfTimeframeFresh,
  isMtfMarketDataReadyFor,
  MTF_MARKET_MAX_AGE_MS,
  type MtfTimeframes,
  useMtfMarketData,
} from "@/features/market/useMtfMarketData";
import { materializeOperations } from "@/presentation/overlay-operation-plan";
import { createMarketSeriesKey, marketDataStore } from "./market-data-store";
import { resetSharedFuturesKlineRequests } from "./shared-kline-request";

const fetchMocks = vi.hoisted(() => ({ fetchFuturesKlines: vi.fn() }));
vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  fetchFuturesKlines: fetchMocks.fetchFuturesKlines,
}));

afterEach(() => resetSharedFuturesKlineRequests());

const contract = (apiSymbol: string): BinanceFuturesContract => ({
  apiSymbol,
  displaySymbol: apiSymbol,
  pair: apiSymbol,
  baseAsset: apiSymbol.replace("USDT", ""),
  quoteAsset: "USDT",
  marginAsset: "USDT",
  contractType: "PERPETUAL",
  status: "TRADING",
  onboardDate: 0,
  tickSize: 0.1,
  pricePrecision: 1,
  quantityPrecision: 3,
});

const candle = (close: number): BinanceFuturesKline => ({
  openTime: 1,
  closeTime: 2,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 1,
  isClosed: true,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

describe("MTF market data and overlay operations", () => {
  it("uses explicit closure provenance and honors an historical MTF cutoff", () => {
    const now = 100;
    const candles = [
      { closeTime: 99 },
      { closeTime: 100 },
      { closeTime: 100, isClosed: true },
      { closeTime: 101, isClosed: true },
      { closeTime: 99, isClosed: false },
    ];
    expect(closedKlines(candles as never, now)).toEqual([candles[2]]);
  });

  it("marks an MTF context stale after its refresh freshness budget", () => {
    const timeframes = { lower: "15M", primary: "4H", higher: "1D" } as const;
    const refreshedAt = 1_000;
    const data = {
      identity: createMtfMarketIdentity("BTCUSDT", timeframes),
      status: "ready" as const,
      lower: [candle(100)],
      primary: [candle(100)],
      higher: [candle(100)],
      missing: [],
      lastSuccessfulAt: { "15M": refreshedAt, "4H": refreshedAt, "1D": refreshedAt },
    };

    expect(isMtfTimeframeFresh(data, "1D", refreshedAt + MTF_MARKET_MAX_AGE_MS)).toBe(true);
    expect(isMtfTimeframeFresh(data, "1D", refreshedAt + MTF_MARKET_MAX_AGE_MS + 1)).toBe(false);
  });

  it("keeps the analysis-facing MTF object stable while a metadata-only refresh starts", async () => {
    fetchMocks.fetchFuturesKlines.mockReset();
    const refresh = deferred<readonly BinanceFuturesKline[]>();
    let requestCount = 0;
    fetchMocks.fetchFuturesKlines.mockImplementation(() => {
      requestCount += 1;
      return requestCount <= 3 ? Promise.resolve([candle(100)]) : refresh.promise;
    });
    const timeframes = { lower: "15M", primary: "4H", higher: "1D" } as const;
    const { result, unmount } = renderHook(() => useMtfMarketData(contract("PERFUSDT"), timeframes));

    await waitFor(() => expect(result.current.status).toBe("ready"));
    const stable = result.current;
    let refreshPromise!: Promise<readonly BinanceFuturesKline[]>;
    act(() => {
      refreshPromise = marketDataStore.ensureHistory(
        createMarketSeriesKey("PERFUSDT", "15m"),
        { limit: 500, forceRefresh: true },
      );
    });

    expect(result.current).toBe(stable);

    await act(async () => {
      refresh.resolve([candle(100)]);
      await refreshPromise;
    });
    unmount();
  });

  it("hides data from the previous symbol immediately after a market switch", async () => {
    fetchMocks.fetchFuturesKlines.mockReset();
    fetchMocks.fetchFuturesKlines.mockImplementation((symbol: string) => {
      if (symbol === "BTCUSDT") return Promise.resolve([candle(100)]);
      return new Promise<readonly BinanceFuturesKline[]>(() => undefined);
    });
    const timeframes = { lower: "15M", primary: "4H", higher: "1D" } as const;
    const { result, rerender, unmount } = renderHook(
      ({ market }) => useMtfMarketData(market, timeframes),
      { initialProps: { market: contract("BTCUSDT") } },
    );

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.lower[0]?.close).toBe(100);

    act(() => rerender({ market: contract("ETHUSDT") }));
    expect(result.current.identity).toEqual(createMtfMarketIdentity("ETHUSDT", timeframes));
    expect(result.current.status).toBe("loading");
    expect(result.current.lower).toEqual([]);
    expect(result.current.primary).toEqual([]);
    expect(result.current.higher).toEqual([]);
    unmount();
  });

  it("ignores late BTC responses after ETH becomes the active identity", async () => {
    fetchMocks.fetchFuturesKlines.mockReset();
    const btcRequests = Array.from({ length: 3 }, () => deferred<readonly BinanceFuturesKline[]>());
    const ethRequests = Array.from({ length: 3 }, () => deferred<readonly BinanceFuturesKline[]>());
    const requestIndex = { BTCUSDT: 0, ETHUSDT: 0 };
    fetchMocks.fetchFuturesKlines.mockImplementation((symbol: keyof typeof requestIndex) => {
      const requests = symbol === "BTCUSDT" ? btcRequests : ethRequests;
      return requests[requestIndex[symbol]++].promise;
    });
    const timeframes = { lower: "15M", primary: "4H", higher: "1D" } as const;
    const { result, rerender, unmount } = renderHook(
      ({ market }) => useMtfMarketData(market, timeframes),
      { initialProps: { market: contract("BTCUSDT") } },
    );

    rerender({ market: contract("ETHUSDT") });
    await act(async () => {
      ethRequests.forEach((request) => request.resolve([candle(200)]));
    });
    await waitFor(() => expect(isMtfMarketDataReadyFor(result.current, "ETHUSDT", timeframes)).toBe(true));
    expect(result.current.lower[0]?.close).toBe(200);

    await act(async () => {
      btcRequests.forEach((request) => request.resolve([candle(100)]));
    });
    expect(isMtfMarketDataReadyFor(result.current, "ETHUSDT", timeframes)).toBe(true);
    expect(result.current.identity.apiSymbol).toBe("ETHUSDT");
    expect(result.current.lower[0]?.close).toBe(200);
    expect(result.current.primary[0]?.close).toBe(200);
    expect(result.current.higher[0]?.close).toBe(200);
    unmount();
  });

  it("hides candles immediately when the timeframe identity changes", async () => {
    fetchMocks.fetchFuturesKlines.mockReset();
    const initialIntervals = new Set(["15m", "4h", "1d"]);
    fetchMocks.fetchFuturesKlines.mockImplementation((_symbol: string, interval: string) => {
      if (initialIntervals.has(interval)) return Promise.resolve([candle(100)]);
      return new Promise<readonly BinanceFuturesKline[]>(() => undefined);
    });
    const initialTimeframes = { lower: "15M", primary: "4H", higher: "1D" } as const;
    const nextTimeframes = { lower: "30M", primary: "2H", higher: "1W" } as const;
    const { result, rerender, unmount } = renderHook(
      ({ timeframes }: { timeframes: MtfTimeframes }) => useMtfMarketData(contract("BTCUSDT"), timeframes),
      { initialProps: { timeframes: initialTimeframes } },
    );

    await waitFor(() => expect(isMtfMarketDataReadyFor(result.current, "BTCUSDT", initialTimeframes)).toBe(true));
    expect(result.current.primary[0]?.close).toBe(100);

    rerender({ timeframes: nextTimeframes });
    expect(result.current.identity).toEqual(createMtfMarketIdentity("BTCUSDT", nextTimeframes));
    expect(result.current.status).toBe("loading");
    expect(result.current.lower).toEqual([]);
    expect(result.current.primary).toEqual([]);
    expect(result.current.higher).toEqual([]);
    unmount();
  });

  it("fetches a duplicated boundary timeframe once and shares the official result across roles", async () => {
    fetchMocks.fetchFuturesKlines.mockReset().mockResolvedValue([candle(100)]);
    const timeframes = { lower: "15M", primary: "15M", higher: "1D" } as const;
    const { result, unmount } = renderHook(() => useMtfMarketData(contract("BTCUSDT"), timeframes));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(fetchMocks.fetchFuturesKlines).toHaveBeenCalledTimes(2);
    expect(result.current.lower).toEqual(result.current.primary);
    unmount();
  });

  it("preserves operation identity and label", () => {
    const operations = materializeOperations([{ id: "target-x", kind: "LEVEL", priority: 1, label: "X", operation: { type: "DRAW_DERIVED_OVERLAY", objectId: "route:x", label: "X" } }]);
    expect(operations).toEqual([{ id: "target-x", label: "X", operation: { type: "DRAW_DERIVED_OVERLAY", objectId: "route:x", label: "X" } }]);
  });
});
