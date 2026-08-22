import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import {
  createMarketSeriesKey,
  MarketDataStore,
  marketDataStore,
} from "./market-data-store";

const api = vi.hoisted(() => ({ fetchFuturesKlines: vi.fn() }));

vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  fetchFuturesKlines: api.fetchFuturesKlines,
}));

const candle = (openTime: number, isClosed = true): BinanceFuturesKline => ({
  openTime,
  closeTime: openTime + 59_999,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

beforeEach(() => {
  api.fetchFuturesKlines.mockReset();
  marketDataStore.reset();
});

describe("keyed market data store", () => {
  it("normalizes symbols and exposes an empty identity-safe snapshot", () => {
    const key = createMarketSeriesKey(" btcusdt ", "4h");
    const store = new MarketDataStore();
    const first = store.getSnapshot(key);
    const second = store.getSnapshot({ ...key, id: "wrong" });

    expect(key).toEqual({ apiSymbol: "BTCUSDT", interval: "4h", id: "BTCUSDT:4h" });
    expect(second).toBe(first);
    expect(first.closed).toEqual([]);
    expect(first.status).toBe("idle");
  });

  it("deduplicates history requests while isolating consumer aborts", async () => {
    const pending = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines.mockReturnValue(pending.promise);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");
    const controller = new AbortController();

    const abandoned = store.ensureHistory(key, { limit: 500, signal: controller.signal });
    const retained = store.ensureHistory(key, { limit: 240 });
    controller.abort();
    pending.resolve([candle(1)]);

    await expect(abandoned).rejects.toMatchObject({ name: "AbortError" });
    await expect(retained).resolves.toEqual([candle(1)]);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot(key).lastSuccessfulAt).toBeTypeOf("number");
  });

  it("registers an in-flight token before notifying subscribers", async () => {
    api.fetchFuturesKlines.mockResolvedValue([candle(1)]);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");
    let reentrantRequest: Promise<readonly BinanceFuturesKline[]> | undefined;
    store.subscribe(key, () => {
      if (!reentrantRequest) reentrantRequest = store.ensureHistory(key, { limit: 100, forceRefresh: true });
    });

    const request = store.ensureHistory(key, { limit: 100 });
    await request;
    await reentrantRequest;

    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(1);
  });

  it("keeps refresh state active when a smaller request finishes after a larger one starts", async () => {
    const small = deferred<readonly BinanceFuturesKline[]>();
    const large = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines
      .mockReturnValueOnce(small.promise)
      .mockReturnValueOnce(large.promise);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");

    const smallRequest = store.ensureHistory(key, { limit: 100 });
    await Promise.resolve();
    const largeRequest = store.ensureHistory(key, { limit: 500 });
    await Promise.resolve();
    small.resolve([candle(1)]);
    await smallRequest;

    expect(store.getSnapshot(key).isRefreshing).toBe(true);
    large.resolve([candle(1), candle(2)]);
    await largeRequest;
    expect(store.getSnapshot(key).isRefreshing).toBe(false);
  });

  it("keeps refresh state active until a superseded request settles", async () => {
    const older = deferred<readonly BinanceFuturesKline[]>();
    const newer = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");

    const olderRequest = store.ensureHistory(key, { limit: 100 });
    await Promise.resolve();
    const newerRequest = store.ensureHistory(key, { limit: 500 });
    await Promise.resolve();

    const newerCandle = { ...candle(2), close: 105 };
    const olderCandle = { ...candle(2), close: 95 };
    newer.resolve([newerCandle]);
    await newerRequest;

    expect(store.getSnapshot(key).closed).toEqual([newerCandle]);
    expect(store.getSnapshot(key).isRefreshing).toBe(true);

    older.resolve([olderCandle]);
    await olderRequest;

    expect(store.getSnapshot(key).closed).toEqual([newerCandle]);
    expect(store.getSnapshot(key).isRefreshing).toBe(false);
  });

  it("coalesces a forced caller with an adequate active request", async () => {
    const pending = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines.mockReturnValue(pending.promise);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");

    const initial = store.ensureHistory(key, { limit: 500 });
    const forced = store.ensureHistory(key, { limit: 240, forceRefresh: true });
    await Promise.resolve();

    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(1);
    pending.resolve([candle(1), candle(2)]);

    await expect(initial).resolves.toEqual([candle(1), candle(2)]);
    await expect(forced).resolves.toEqual([candle(1), candle(2)]);
  });

  it("does not evict a newly subscribed entry before its request is registered", async () => {
    const pending = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines.mockReturnValue(pending.promise);
    const store = new MarketDataStore(1);
    const pinnedKey = createMarketSeriesKey("ETHUSDT", "1h");
    const key = createMarketSeriesKey("BTCUSDT", "1h");
    const pinnedUnsubscribe = store.subscribe(pinnedKey, vi.fn());
    const listener = vi.fn();
    const unsubscribe = store.subscribe(key, listener);

    const request = store.ensureHistory(key, { limit: 100 });
    const forced = store.ensureHistory(key, { limit: 50, forceRefresh: true });
    await Promise.resolve();

    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot(key).isRefreshing).toBe(true);

    pending.resolve([candle(1)]);
    await request;
    await forced;
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    pinnedUnsubscribe();
  });

  it("does not prune a superseded entry while its older request is pending", async () => {
    const older = deferred<readonly BinanceFuturesKline[]>();
    const newer = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const store = new MarketDataStore(1);
    const key = createMarketSeriesKey("BTCUSDT", "1h");

    const olderRequest = store.ensureHistory(key, { limit: 100 });
    await Promise.resolve();
    const newerRequest = store.ensureHistory(key, { limit: 500 });
    await Promise.resolve();
    newer.resolve([candle(1), candle(2)]);
    await newerRequest;

    expect(store.getSnapshot(key).isRefreshing).toBe(true);
    store.getSnapshot(createMarketSeriesKey("ETHUSDT", "1h"));
    await expect(store.ensureHistory(key, { limit: 1 })).resolves.toEqual([candle(2)]);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(2);

    older.resolve([candle(1)]);
    await olderRequest;
    expect(store.getSnapshot(key).isRefreshing).toBe(false);
  });

  it("keeps refresh state active when websocket data arrives during REST refresh", async () => {
    const pending = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines.mockReturnValue(pending.promise);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");

    const request = store.ensureHistory(key, { limit: 100 });
    await Promise.resolve();
    store.mergeClosed(key, [{ ...candle(2), close: 105 }], { source: "WS" });
    expect(store.getSnapshot(key).isRefreshing).toBe(true);

    pending.resolve([candle(1)]);
    await request;
    expect(store.getSnapshot(key).isRefreshing).toBe(false);
  });

  it("ignores a superseded REST response after the newer refresh completes", async () => {
    const older = deferred<readonly BinanceFuturesKline[]>();
    const newer = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");

    const olderRequest = store.ensureHistory(key, { limit: 100 });
    await Promise.resolve();
    const newerRequest = store.ensureHistory(key, { limit: 500, forceRefresh: true });
    await Promise.resolve();

    const newerCandle = { ...candle(2), close: 105 };
    const olderCandle = { ...candle(2), close: 95 };
    newer.resolve([newerCandle]);
    await newerRequest;
    older.resolve([olderCandle]);
    await olderRequest;

    expect(store.getSnapshot(key).closed).toEqual([newerCandle]);
  });

  it("keeps running candles outside closed history and promotes final events", () => {
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "4h");
    store.setRunning(key, candle(2, false));
    expect(store.getSnapshot(key).running?.openTime).toBe(2);
    expect(store.getSnapshot(key).closed).toEqual([]);

    store.setRunning(key, candle(2, true));
    expect(store.getSnapshot(key).closed.map((item) => item.openTime)).toEqual([2]);
    expect(store.getSnapshot(key).running).toBeUndefined();
  });

  it("does not publish an unchanged forming candle twice", () => {
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "4h");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(key, listener);
    const forming = candle(2, false);

    store.setRunning(key, forming);
    const firstSnapshot = store.getSnapshot(key);
    store.setRunning(key, { ...forming });

    expect(store.getSnapshot(key)).toBe(firstSnapshot);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setRunning(key, { ...forming, close: 101 });
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("does not notify history-only listeners for forming candles", () => {
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "4h");
    const historyListener = vi.fn();
    const runningListener = vi.fn();
    const unsubscribeHistory = store.subscribe(key, historyListener, { includeRunning: false });
    const unsubscribeRunning = store.subscribe(key, runningListener, { includeRunning: true });

    store.setRunning(key, candle(2, false));

    expect(historyListener).not.toHaveBeenCalled();
    expect(runningListener).toHaveBeenCalledTimes(1);

    store.mergeClosed(key, [candle(2)]);

    expect(historyListener).toHaveBeenCalledTimes(1);
    expect(runningListener).toHaveBeenCalledTimes(2);
    unsubscribeHistory();
    unsubscribeRunning();
  });

  it("does not let late REST or backfill data overwrite a websocket-confirmed candle", () => {
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "4h");
    const websocketCandle = { ...candle(2), close: 105, high: 106 };
    const staleRestCandle = { ...candle(2), close: 100, high: 101 };
    const staleBackfillCandle = { ...candle(2), close: 102, high: 103 };

    store.mergeClosed(key, [websocketCandle], { source: "WS" });
    store.mergeClosed(key, [staleRestCandle], { source: "REST" });
    store.mergeClosed(key, [staleBackfillCandle], { source: "BACKFILL" });

    expect(store.getSnapshot(key).closed).toEqual([websocketCandle]);
  });

  it("does not repopulate after a reset invalidates an in-flight request", async () => {
    const pending = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines.mockReturnValue(pending.promise);
    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");
    const request = store.ensureHistory(key, { limit: 100 });

    store.reset();
    pending.resolve([candle(1)]);
    await expect(request).resolves.toEqual([candle(1)]);
    expect(store.size()).toBe(0);
  });

  it("notifies subscribers and evicts only the least recently used idle entry", () => {
    const store = new MarketDataStore(2);
    const keyA = createMarketSeriesKey("AUSDT", "1h");
    const keyB = createMarketSeriesKey("BUSDT", "1h");
    const keyC = createMarketSeriesKey("CUSDT", "1h");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(keyA, listener);

    store.mergeClosed(keyA, [candle(1)]);
    store.mergeClosed(keyB, [candle(1)]);
    store.getSnapshot(keyA);
    store.mergeClosed(keyC, [candle(1)]);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.size()).toBe(2);
    expect(store.getSnapshot(keyA).closed).toHaveLength(1);
    expect(store.getSnapshot(keyB).closed).toEqual([]);
    unsubscribe();
  });
});
