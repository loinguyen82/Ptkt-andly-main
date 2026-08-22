import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import {
  requestSharedFuturesKlines,
  SHARED_KLINE_CACHE_MAX_ENTRIES,
  SHARED_KLINE_CACHE_TTL_MS,
  resetSharedFuturesKlineRequests,
} from "./shared-kline-request";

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
  const promise = new Promise<T>((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

describe("shared Futures kline requests", () => {
  beforeEach(() => {
    resetSharedFuturesKlineRequests();
    api.fetchFuturesKlines.mockReset();
  });

  it("coalesces concurrent consumers and gives each its requested tail", async () => {
    const rows = [candle(1), candle(2), candle(3)];
    api.fetchFuturesKlines.mockResolvedValue(rows);

    const wide = requestSharedFuturesKlines("BTCUSDT", "4h", 1_000);
    const narrow = requestSharedFuturesKlines("BTCUSDT", "4h", 2);

    await expect(wide).resolves.toEqual(rows);
    await expect(narrow).resolves.toEqual(rows.slice(-2));
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(1);
    expect(api.fetchFuturesKlines).toHaveBeenCalledWith("BTCUSDT", "4h", 1_000);
  });

  it("does not let one unmounted consumer abort a shared dashboard request", async () => {
    const pending = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines.mockReturnValue(pending.promise);
    const controller = new AbortController();

    const abandoned = requestSharedFuturesKlines("BTCUSDT", "1h", 500, { signal: controller.signal });
    const retained = requestSharedFuturesKlines("BTCUSDT", "1h", 240);
    controller.abort();
    pending.resolve([candle(1)]);

    await expect(abandoned).rejects.toMatchObject({ name: "AbortError" });
    await expect(retained).resolves.toEqual([candle(1)]);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(1);
  });

  it("starts a larger request instead of handing a primary engine an undersized page", async () => {
    const small = deferred<readonly BinanceFuturesKline[]>();
    const large = deferred<readonly BinanceFuturesKline[]>();
    api.fetchFuturesKlines
      .mockReturnValueOnce(small.promise)
      .mockReturnValueOnce(large.promise);

    const reaction = requestSharedFuturesKlines("BTCUSDT", "1d", 240);
    const primary = requestSharedFuturesKlines("BTCUSDT", "1d", 1_000);
    small.resolve([candle(1)]);
    large.resolve([candle(1), candle(2)]);

    await expect(reaction).resolves.toEqual([candle(1)]);
    await expect(primary).resolves.toEqual([candle(1), candle(2)]);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(2);
  });

  it("bypasses a completed cache entry for an explicit boundary refresh", async () => {
    api.fetchFuturesKlines
      .mockResolvedValueOnce([candle(1), candle(2)])
      .mockResolvedValueOnce([candle(1), candle(2), candle(3)]);

    await requestSharedFuturesKlines("BTCUSDT", "1d", 2);
    const refreshed = await requestSharedFuturesKlines("BTCUSDT", "1d", 2, { forceRefresh: true });

    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(2);
    expect(refreshed).toEqual([candle(2), candle(3)]);
  });

  it("expires completed pages after the bounded TTL", async () => {
    vi.useFakeTimers();
    try {
      api.fetchFuturesKlines.mockResolvedValue([candle(1)]);
      await requestSharedFuturesKlines("BTCUSDT", "15m", 10);
      await vi.advanceTimersByTimeAsync(SHARED_KLINE_CACHE_TTL_MS + 1);
      await requestSharedFuturesKlines("BTCUSDT", "15m", 10);

      expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("evicts the least recently used symbol when the cache reaches its bound", async () => {
    api.fetchFuturesKlines.mockResolvedValue([candle(1)]);
    for (let index = 0; index < SHARED_KLINE_CACHE_MAX_ENTRIES; index += 1) {
      await requestSharedFuturesKlines(`COIN${index}USDT`, "1h", 10);
    }
    // Touch the first entry so the second one becomes the oldest.
    await requestSharedFuturesKlines("COIN0USDT", "1h", 10);
    await requestSharedFuturesKlines(`COIN${SHARED_KLINE_CACHE_MAX_ENTRIES}USDT`, "1h", 10);
    await requestSharedFuturesKlines("COIN0USDT", "1h", 10);
    await requestSharedFuturesKlines("COIN1USDT", "1h", 10);

    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(SHARED_KLINE_CACHE_MAX_ENTRIES + 2);
  });
});
