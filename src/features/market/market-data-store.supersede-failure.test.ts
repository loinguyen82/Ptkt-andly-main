import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { createMarketSeriesKey, MarketDataStore } from "./market-data-store";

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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  api.fetchFuturesKlines.mockReset();
});

describe("MarketDataStore superseded history failures", () => {
  it("retains a successful smaller response when the superseding larger request fails", async () => {
    const smaller = deferred<readonly BinanceFuturesKline[]>();
    const larger = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines
      .mockReturnValueOnce(smaller.promise)
      .mockReturnValueOnce(larger.promise);

    const store = new MarketDataStore();
    const key = createMarketSeriesKey("BTCUSDT", "1h");
    const smallerRequest = store.ensureHistory(key, { limit: 100 });
    await Promise.resolve();
    const largerRequest = store.ensureHistory(key, { limit: 500 });
    await Promise.resolve();

    const usableHistory = [candle(1), candle(2)];
    smaller.resolve(usableHistory);
    await expect(smallerRequest).resolves.toEqual(usableHistory);

    expect(store.getSnapshot(key).closed).toEqual(usableHistory);
    expect(store.getSnapshot(key).isRefreshing).toBe(true);
    expect(store.getSnapshot(key).retainedLimit).toBe(100);

    larger.reject(new Error("larger refresh failed"));
    await expect(largerRequest).rejects.toThrow("larger refresh failed");

    const snapshot = store.getSnapshot(key);
    expect(snapshot.closed).toEqual(usableHistory);
    expect(snapshot.status).toBe("ready");
    expect(snapshot.isRefreshing).toBe(false);
    expect(snapshot.retainedLimit).toBe(100);
    expect(snapshot.error?.code).toBe("MARKET_HISTORY_REQUEST_FAILED");
  });
});
