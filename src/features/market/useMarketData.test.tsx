// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesContract, BinanceFuturesKline } from "@/api/binanceFutures";
import type { Timeframe } from "@/data/tradingData";
import {
  mergeClosedMarketKlines,
  missingClosedKlineBackfillRange,
  useMarketData,
} from "./useMarketData";
import { createMarketSeriesKey, marketDataStore } from "./market-data-store";
import { resetSharedFuturesKlineRequests } from "./shared-kline-request";

const api = vi.hoisted(() => ({
  fetchHistoricalFuturesKlines: vi.fn(),
  fetchFuturesKlines: vi.fn(),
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

const market = (apiSymbol: string): BinanceFuturesContract => ({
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

const btcCandle: BinanceFuturesKline = {
  openTime: 1,
  closeTime: 2,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed: true,
};

const FOUR_HOURS = 4 * 60 * 60 * 1_000;

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readonly url: string;
  readyState = FakeWebSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.(new CloseEvent("close"));
  }
}

afterEach(() => {
  FakeWebSocket.instances = [];
  resetSharedFuturesKlineRequests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useMarketData market identity", () => {
  it("never exposes candles from the previous symbol after a rerender", async () => {
    const never = new Promise<never>(() => undefined);
    api.fetchFuturesKlines.mockReset().mockImplementation((symbol: string) => symbol === "BTCUSDT" ? Promise.resolve([btcCandle]) : never);
    api.fetchFuturesTicker.mockReset().mockImplementation((symbol: string) => symbol === "BTCUSDT" ? Promise.resolve({
      apiSymbol: symbol,
      lastPrice: 100,
      priceChangePercent: 0,
      highPrice: 101,
      lowPrice: 99,
      quoteVolume: 1,
    }) : never);
    api.fetchFuturesPremiumIndex.mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockResolvedValue(null);
    vi.stubGlobal("WebSocket", undefined);

    const { result, rerender, unmount } = renderHook(
      ({ contract }) => useMarketData(contract, "4H"),
      { initialProps: { contract: market("BTCUSDT") } },
    );
    await waitFor(() => expect(result.current.klines).toHaveLength(1));

    act(() => rerender({ contract: market("ETHUSDT") }));
    expect(result.current.klines).toEqual([]);
    expect(result.current.marketPair).toBeNull();
    expect(result.current.ticker).toBeUndefined();
    expect(result.current.marketLoading).toBe(true);
    unmount();
  });

  it("reports partial endpoint failures instead of rendering unexplained dashes", async () => {
    api.fetchFuturesKlines.mockReset().mockResolvedValue([btcCandle]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockRejectedValue(new Error("funding offline"));
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", openInterest: 10, time: 1 });
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", longShortRatio: 1, longAccount: 0.5, shortAccount: 0.5, timestamp: 1 });
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(null);
    vi.stubGlobal("WebSocket", undefined);

    const contract = market("BTCUSDT");
    const { result, unmount } = renderHook(() => useMarketData(contract, "4H"));
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    expect(result.current.marketError).toBeUndefined();
    expect(result.current.marketWarning).toContain("funding/mark price");
    expect(result.current.klines).toHaveLength(1);
    unmount();
  });

  it("does not restart market requests when the parent recreates an equivalent contract object", async () => {
    api.fetchFuturesKlines.mockReset().mockResolvedValue([btcCandle]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", undefined);

    const { result, rerender, unmount } = renderHook(
      ({ contract }) => useMarketData(contract, "4H"),
      { initialProps: { contract: market("BTCUSDT") } },
    );
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    await waitFor(() => expect(api.fetchFuturesRunningKline).toHaveBeenCalled());
    const callCounts = {
      klines: api.fetchFuturesKlines.mock.calls.length,
      ticker: api.fetchFuturesTicker.mock.calls.length,
      running: api.fetchFuturesRunningKline.mock.calls.length,
    };

    rerender({ contract: market("BTCUSDT") });
    await act(async () => Promise.resolve());

    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(callCounts.klines);
    expect(api.fetchFuturesTicker).toHaveBeenCalledTimes(callCounts.ticker);
    expect(api.fetchFuturesRunningKline).toHaveBeenCalledTimes(callCounts.running);
    unmount();
  });

  it("renders the chart without waiting for a pending supplemental metric", async () => {
    const pendingPremium = deferred<undefined>();
    api.fetchFuturesKlines.mockReset().mockResolvedValue([btcCandle]);
    api.fetchFuturesTicker.mockReset()
      .mockResolvedValueOnce({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 })
      .mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 200, priceChangePercent: 1, highPrice: 201, lowPrice: 99, quoteVolume: 2 });
    api.fetchFuturesPremiumIndex.mockReset().mockReturnValue(pendingPremium.promise);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", undefined);

    const { result, unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));
    await waitFor(() => expect(result.current.ticker?.lastPrice).toBe(200));
    await waitFor(() => expect(result.current.marketLoading).toBe(false));

    await act(async () => pendingPremium.resolve(undefined));

    expect(result.current.ticker?.lastPrice).toBe(200);
    expect(result.current.marketPair?.currentPrice).toBe(200);
    unmount();
  });

  it("recovers stale fatal state and ticker warning after fallback polling succeeds", async () => {
    const pendingTicker = deferred<{
      apiSymbol: string;
      lastPrice: number;
      priceChangePercent: number;
      highPrice: number;
      lowPrice: number;
      quoteVolume: number;
    }>();
    api.fetchFuturesKlines.mockReset().mockImplementation((_symbol: string, interval: string) => (
      interval === "1d" ? Promise.resolve([btcCandle]) : Promise.reject(new Error("kline offline"))
    ));
    api.fetchFuturesTicker.mockReset()
      .mockRejectedValueOnce(new Error("ticker offline"))
      .mockReturnValue(pendingTicker.promise);
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", undefined);

    const { result, unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    expect(result.current.marketError).toContain("Không có dữ liệu giá");
    expect(result.current.marketWarning).toContain("giá 24h");

    await act(async () => pendingTicker.resolve({
      apiSymbol: "BTCUSDT",
      lastPrice: 100,
      priceChangePercent: 0,
      highPrice: 101,
      lowPrice: 99,
      quoteVolume: 1,
    }));
    await waitFor(() => expect(result.current.ticker?.lastPrice).toBe(100));

    expect(result.current.marketPair?.currentPrice).toBe(100);
    expect(result.current.marketError).toBe("Chưa nhận được dữ liệu nến.");
    expect(result.current.marketWarning ?? "").not.toContain("giá 24h");
    unmount();
  });

  it("ignores a queued ticker event from a socket disposed during a symbol switch", async () => {
    api.fetchFuturesKlines.mockReset().mockImplementation((symbol: string) => Promise.resolve([
      { ...btcCandle, close: symbol === "BTCUSDT" ? 100 : 200 },
    ]));
    api.fetchFuturesTicker.mockReset().mockImplementation((symbol: string) => Promise.resolve({
      apiSymbol: symbol,
      lastPrice: symbol === "BTCUSDT" ? 100 : 200,
      priceChangePercent: 0,
      highPrice: symbol === "BTCUSDT" ? 101 : 201,
      lowPrice: symbol === "BTCUSDT" ? 99 : 199,
      quoteVolume: 1,
    }));
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { result, rerender, unmount } = renderHook(
      ({ contract }) => useMarketData(contract, "4H"),
      { initialProps: { contract: market("BTCUSDT") } },
    );
    await waitFor(() => expect(result.current.ticker?.apiSymbol).toBe("BTCUSDT"));
    const disposedTickerSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@ticker"));
    expect(disposedTickerSocket).toBeDefined();

    rerender({ contract: market("ETHUSDT") });
    await waitFor(() => expect(result.current.ticker?.apiSymbol).toBe("ETHUSDT"));

    act(() => {
      disposedTickerSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        s: "BTCUSDT",
        c: "999",
        P: "1",
        h: "1000",
        l: "90",
        q: "1",
      }) }));
    });

    expect(result.current.ticker?.apiSymbol).toBe("ETHUSDT");
    expect(result.current.ticker?.lastPrice).toBe(200);
    unmount();
  });

  it("does not clear a newer running candle or resurrect a candle after its final event", async () => {
    api.fetchFuturesKlines.mockReset().mockResolvedValue([btcCandle]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    let renderCount = 0;
    const { result, unmount } = renderHook(() => {
      renderCount += 1;
      return useMarketData(market("BTCUSDT"), "4H");
    });
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    const klineSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_4h"));
    expect(klineSocket).toBeDefined();
    const emitKline = (period: number, isClosed: boolean) => {
      const openTime = period * FOUR_HOURS;
      klineSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        k: {
          s: "BTCUSDT",
          i: "4h",
          t: openTime,
          T: openTime + FOUR_HOURS - 1,
          o: "100",
          h: "101",
          l: "99",
          c: "100",
          v: "1",
          x: isClosed,
        },
      }) }));
    };

    const rendersBeforeRunning = renderCount;
    act(() => emitKline(3, false));
    expect(renderCount).toBe(rendersBeforeRunning);
    expect(marketDataStore.getSnapshot(createMarketSeriesKey("BTCUSDT", "4h")).running?.openTime).toBe(3 * FOUR_HOURS);

    act(() => emitKline(1, true));
    expect(marketDataStore.getSnapshot(createMarketSeriesKey("BTCUSDT", "4h")).running?.openTime).toBe(3 * FOUR_HOURS);

    act(() => emitKline(3, true));
    expect(marketDataStore.getSnapshot(createMarketSeriesKey("BTCUSDT", "4h")).running).toBeUndefined();

    act(() => emitKline(3, false));
    expect(marketDataStore.getSnapshot(createMarketSeriesKey("BTCUSDT", "4h")).running).toBeUndefined();
    unmount();
  });

  it("keeps the daily history consumer stable while the daily candle forms", async () => {
    const DAY = 24 * 60 * 60 * 1_000;
    const dailyCandle = { ...btcCandle, openTime: 0, closeTime: DAY - 1 };
    api.fetchFuturesKlines.mockReset().mockResolvedValue([dailyCandle]);
    api.fetchHistoricalFuturesKlines.mockReset().mockResolvedValue([]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    let renderCount = 0;
    const { result, unmount } = renderHook(() => {
      renderCount += 1;
      return useMarketData(market("BTCUSDT"), "1D");
    });
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    const klineSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_1d"));
    expect(klineSocket).toBeDefined();
    const formingOpenTime = dailyCandle.openTime + DAY;
    const emitKline = (isClosed: boolean) => {
      klineSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        k: {
          s: "BTCUSDT",
          i: "1d",
          t: formingOpenTime,
          T: formingOpenTime + DAY - 1,
          o: "100",
          h: "101",
          l: "99",
          c: "100",
          v: "1",
          x: isClosed,
        },
      }) }));
    };

    const rendersBeforeForming = renderCount;
    act(() => emitKline(false));
    expect(renderCount).toBe(rendersBeforeForming);
    expect(marketDataStore.getSnapshot(createMarketSeriesKey("BTCUSDT", "1d")).running?.openTime).toBe(formingOpenTime);

    act(() => emitKline(true));
    await waitFor(() => expect(result.current.klines.at(-1)?.openTime).toBe(formingOpenTime));
    expect(renderCount).toBeGreaterThan(rendersBeforeForming);
    unmount();
  });

  it("seeds the running candle while the websocket is still waiting for its first event", async () => {
    const forming = {
      ...btcCandle,
      openTime: 3,
      closeTime: 4,
      close: 100.5,
      isClosed: false,
    };
    api.fetchFuturesKlines.mockReset().mockResolvedValue([btcCandle]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100.5, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(forming);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { result, unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));

    await waitFor(() => expect(marketDataStore.getSnapshot(createMarketSeriesKey("BTCUSDT", "4h")).running).toEqual(forming));
    expect(FakeWebSocket.instances.some((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_4h"))).toBe(true);
    expect(api.fetchFuturesRunningKline).toHaveBeenCalledWith("BTCUSDT", "4h", expect.any(Object));
    unmount();
  });

  it("backfills the first forming candle after a reconnect starts beyond cached history", async () => {
    const cached = { ...btcCandle, openTime: 0, closeTime: FOUR_HOURS - 1 };
    const missing = { ...cached, openTime: FOUR_HOURS, closeTime: 2 * FOUR_HOURS - 1 };
    api.fetchFuturesKlines.mockReset().mockResolvedValue([cached]);
    api.fetchHistoricalFuturesKlines.mockReset().mockResolvedValue([missing]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { result, unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    const klineSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_4h"));
    act(() => klineSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
      k: {
        s: "BTCUSDT", i: "4h", t: 3 * FOUR_HOURS, T: 4 * FOUR_HOURS - 1,
        o: "100", h: "101", l: "99", c: "100", v: "1", x: false,
      },
    }) })));

    await waitFor(() => expect(api.fetchHistoricalFuturesKlines).toHaveBeenCalledWith(expect.objectContaining({
      startTime: FOUR_HOURS,
      endTime: 3 * FOUR_HOURS - 1,
    })));
    expect(marketDataStore.getSnapshot(createMarketSeriesKey("BTCUSDT", "4h")).running?.openTime).toBe(3 * FOUR_HOURS);
    unmount();
  });

  it("backfills the first finalized candle after a reconnect before exposing it", async () => {
    const cached = { ...btcCandle, openTime: 0, closeTime: FOUR_HOURS - 1 };
    const missing = { ...cached, openTime: FOUR_HOURS, closeTime: 2 * FOUR_HOURS - 1 };
    api.fetchFuturesKlines.mockReset().mockResolvedValue([cached]);
    api.fetchHistoricalFuturesKlines.mockReset().mockResolvedValue([missing]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { result, unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    const klineSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_4h"));
    act(() => klineSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
      k: {
        s: "BTCUSDT", i: "4h", t: 3 * FOUR_HOURS, T: 4 * FOUR_HOURS - 1,
        o: "100", h: "101", l: "99", c: "100", v: "1", x: true,
      },
    }) })));

    await waitFor(() => expect(api.fetchHistoricalFuturesKlines).toHaveBeenCalledWith(expect.objectContaining({
      startTime: FOUR_HOURS,
      endTime: 3 * FOUR_HOURS - 1,
    })));
    expect(result.current.klines.at(-1)?.openTime).toBe(3 * FOUR_HOURS);
    unmount();
  });

  it("continues backfilling when the observed open time advances during a pending repair", async () => {
    const cached = { ...btcCandle, openTime: 0, closeTime: FOUR_HOURS - 1 };
    const firstBackfill = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines.mockReset().mockResolvedValue([cached]);
    api.fetchHistoricalFuturesKlines.mockReset()
      .mockReturnValueOnce(firstBackfill.promise)
      .mockResolvedValueOnce([]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { result, unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    const klineSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_4h"));
    const emitForming = (period: number) => klineSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
      k: {
        s: "BTCUSDT", i: "4h", t: period * FOUR_HOURS, T: (period + 1) * FOUR_HOURS - 1,
        o: "100", h: "101", l: "99", c: "100", v: "1", x: false,
      },
    }) }));

    act(() => emitForming(3));
    await waitFor(() => expect(api.fetchHistoricalFuturesKlines).toHaveBeenCalledTimes(1));
    act(() => emitForming(5));
    await act(async () => firstBackfill.resolve([
      { ...cached, openTime: FOUR_HOURS, closeTime: 2 * FOUR_HOURS - 1 },
      { ...cached, openTime: 2 * FOUR_HOURS, closeTime: 3 * FOUR_HOURS - 1 },
    ]));

    await waitFor(() => expect(api.fetchHistoricalFuturesKlines).toHaveBeenCalledTimes(2));
    expect(api.fetchHistoricalFuturesKlines).toHaveBeenLastCalledWith(expect.objectContaining({
      startTime: 3 * FOUR_HOURS,
      endTime: 5 * FOUR_HOURS - 1,
    }));
    unmount();
  });

  it("polls the running candle on the degraded-feed cadence until the websocket produces valid data", async () => {
    vi.useFakeTimers();
    const forming = {
      ...btcCandle,
      openTime: 3,
      closeTime: 4,
      close: 100.5,
      isClosed: false,
    };
    api.fetchFuturesKlines.mockReset().mockResolvedValue([btcCandle]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100.5, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(forming);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const klineSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_4h"));
    expect(klineSocket).toBeDefined();
    act(() => klineSocket?.onopen?.(new Event("open")));
    const callsBeforeInterval = api.fetchFuturesRunningKline.mock.calls.length;

    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(api.fetchFuturesRunningKline.mock.calls.length).toBeGreaterThan(callsBeforeInterval);

    act(() => klineSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
      k: {
        s: "BTCUSDT", i: "4h", t: FOUR_HOURS, T: 2 * FOUR_HOURS - 1,
        o: "100", h: "101", l: "99", c: "100.5", v: "1", x: false,
      },
    }) })));
    const callsAfterStreamEvent = api.fetchFuturesRunningKline.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });

    expect(api.fetchFuturesRunningKline).toHaveBeenCalledTimes(callsAfterStreamEvent);
    unmount();
  });

  it("keeps the live ticker connection status when only the chart timeframe changes", async () => {
    api.fetchFuturesKlines.mockReset().mockResolvedValue([btcCandle]);
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { result, rerender, unmount } = renderHook(
      ({ timeframe }: { timeframe: Timeframe }) => useMarketData(market("BTCUSDT"), timeframe),
      { initialProps: { timeframe: "4H" as Timeframe } },
    );
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    const tickerSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@ticker"));
    act(() => tickerSocket?.onopen?.(new Event("open")));
    expect(result.current.socketConnected).toBe(true);

    rerender({ timeframe: "1H" });
    await waitFor(() => expect(result.current.marketLoading).toBe(false));

    expect(result.current.socketConnected).toBe(true);
    unmount();
  });

  it("clears the stale no-candle error when the websocket confirms a closed candle", async () => {
    api.fetchFuturesKlines.mockReset().mockImplementation((_symbol: string, interval: string) => (
      interval === "1d" ? Promise.resolve([btcCandle]) : Promise.reject(new Error("history offline"))
    ));
    api.fetchFuturesTicker.mockReset().mockResolvedValue({ apiSymbol: "BTCUSDT", lastPrice: 100, priceChangePercent: 0, highPrice: 101, lowPrice: 99, quoteVolume: 1 });
    api.fetchFuturesPremiumIndex.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesOpenInterest.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesLongShortRatio.mockReset().mockResolvedValue(undefined);
    api.fetchFuturesRunningKline.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const { result, unmount } = renderHook(() => useMarketData(market("BTCUSDT"), "4H"));
    await waitFor(() => expect(result.current.marketLoading).toBe(false));
    expect(result.current.marketError).toBe("Chưa nhận được dữ liệu nến.");
    const klineSocket = FakeWebSocket.instances.find((socket) => socket.url.endsWith("/market/ws/btcusdt@kline_4h"));

    act(() => klineSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
      k: {
        s: "BTCUSDT", i: "4h", t: FOUR_HOURS, T: 2 * FOUR_HOURS - 1,
        o: "100", h: "101", l: "99", c: "100", v: "1", x: true,
      },
    }) })));

    expect(result.current.marketError).toBeUndefined();
    expect(result.current.klines.map((item) => item.openTime)).toEqual([FOUR_HOURS]);
    unmount();
  });
});

describe("official market candle history", () => {
  it("adds or revises only exchange-confirmed closed candles", () => {
    const revised = { ...btcCandle, close: 101, high: 102 };
    const forming = { ...btcCandle, openTime: 3, closeTime: 4, isClosed: false };

    expect(mergeClosedMarketKlines([btcCandle], [forming, revised])).toEqual([revised]);
    expect(mergeClosedMarketKlines([forming], [])).toEqual([]);
  });

  it("keeps history chronological and within its retention limit", () => {
    const older = { ...btcCandle, openTime: 0, closeTime: 1 };
    const newer = { ...btcCandle, openTime: 3, closeTime: 4 };

    expect(mergeClosedMarketKlines([btcCandle], [newer, older], 2).map((item) => item.openTime)).toEqual([1, 3]);
  });

  it("requests every missed closed interval instead of silently retaining a three-candle gap", () => {
    expect(missingClosedKlineBackfillRange(
      [{ ...btcCandle, openTime: 0, closeTime: 59_999 }],
      10 * 60_000,
      60_000,
    )).toEqual({
      startTime: 60_000,
      endTime: 599_999,
    });
  });

  it("does not request a historical backfill when the observed candle directly follows history", () => {
    expect(missingClosedKlineBackfillRange(
      [{ ...btcCandle, openTime: 0, closeTime: 59_999 }],
      60_000,
      60_000,
    )).toBeUndefined();
  });
});
