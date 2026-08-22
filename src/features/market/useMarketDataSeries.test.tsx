// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { createMarketSeriesKey, marketDataStore } from "./market-data-store";
import { useMarketDataSeries, useMarketDataSeriesGroup } from "./useMarketDataSeries";

const api = vi.hoisted(() => ({ fetchFuturesKlines: vi.fn() }));

vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  fetchFuturesKlines: api.fetchFuturesKlines,
}));

const candle = (openTime: number): BinanceFuturesKline => ({
  openTime,
  closeTime: openTime + 59_999,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed: true,
});

afterEach(() => {
  api.fetchFuturesKlines.mockReset();
  marketDataStore.reset();
});

describe("market data series subscriptions", () => {
  it("delivers forming-candle updates to an individual live consumer by default", () => {
    const { result, unmount } = renderHook(() => useMarketDataSeries("BTCUSDT", "1h", {
      limit: 500,
      enabled: false,
    }));

    act(() => {
      marketDataStore.setRunning(createMarketSeriesKey("BTCUSDT", "1h"), {
        ...candle(2),
        isClosed: false,
      });
    });

    expect(result.current.running?.openTime).toBe(2);
    unmount();
  });

  it("can keep an individual history consumer stable during forming-candle updates", async () => {
    const { result, unmount } = renderHook(() => useMarketDataSeries("BTCUSDT", "1h", {
      limit: 500,
      enabled: false,
      includeRunning: false,
    }));
    const historySnapshot = result.current;

    act(() => {
      marketDataStore.setRunning(createMarketSeriesKey("BTCUSDT", "1h"), {
        ...candle(2),
        isClosed: false,
      });
    });
    expect(result.current).toBe(historySnapshot);

    act(() => {
      marketDataStore.mergeClosed(createMarketSeriesKey("BTCUSDT", "1h"), [candle(2)]);
    });
    await waitFor(() => expect(result.current.closed.at(-1)?.openTime).toBe(2));
    unmount();
  });

  it("shares duplicate timeframe requests and reacts to store patches", async () => {
    api.fetchFuturesKlines.mockResolvedValue([candle(1)]);
    const requests = [
      { apiSymbol: "BTCUSDT", interval: "1h", limit: 500 },
      { apiSymbol: "BTCUSDT", interval: "1h", limit: 240 },
    ];
    const { result, unmount } = renderHook(() => useMarketDataSeriesGroup(requests));

    await waitFor(() => expect(result.current[0]?.status).toBe("ready"));
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(1);
    expect(result.current[0]?.closed).toEqual([candle(1)]);
    expect(result.current[1]?.closed).toEqual([candle(1)]);

    marketDataStore.setRunning(createMarketSeriesKey("BTCUSDT", "1h"), { ...candle(2), isClosed: false });
    await waitFor(() => expect(result.current[0]?.running?.openTime).toBe(2));
    unmount();
  });

  it("can ignore forming-candle updates while still receiving closed history", async () => {
    api.fetchFuturesKlines.mockResolvedValue([candle(1)]);
    const requests = [{ apiSymbol: "BTCUSDT", interval: "1h", limit: 500 }];
    const { result, unmount } = renderHook(() => useMarketDataSeriesGroup(requests, {
      includeRunning: false,
    }));

    await waitFor(() => expect(result.current[0]?.status).toBe("ready"));
    const historySnapshot = result.current;

    act(() => {
      marketDataStore.setRunning(createMarketSeriesKey("BTCUSDT", "1h"), {
        ...candle(2),
        isClosed: false,
      });
    });
    expect(result.current).toBe(historySnapshot);

    act(() => {
      marketDataStore.mergeClosed(createMarketSeriesKey("BTCUSDT", "1h"), [candle(2)]);
    });
    await waitFor(() => expect(result.current[0]?.closed.at(-1)?.openTime).toBe(2));
    unmount();
  });

  it("returns an empty snapshot immediately after a key changes", async () => {
    api.fetchFuturesKlines.mockImplementation((symbol: string) => (
      symbol === "BTCUSDT" ? Promise.resolve([candle(1)]) : Promise.resolve([candle(2)])
    ));
    const { result, rerender, unmount } = renderHook(
      ({ symbol }) => useMarketDataSeriesGroup([{ apiSymbol: symbol, interval: "4h", limit: 500 }]),
      { initialProps: { symbol: "BTCUSDT" } },
    );

    await waitFor(() => expect(result.current[0]?.status).toBe("ready"));
    rerender({ symbol: "ETHUSDT" });
    expect(result.current[0]?.closed).toEqual([]);
    unmount();
  });
});
