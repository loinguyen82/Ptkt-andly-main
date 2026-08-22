// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS,
  demoTickerCombinedStreamUrl,
  useDemoFutures,
} from "./useDemoFutures";

const api = vi.hoisted(() => ({ fetchFuturesTicker: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => { resolve = onResolve; });
  return { promise, resolve };
}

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

vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  fetchFuturesTicker: api.fetchFuturesTicker,
}));

describe("useDemoFutures account updates", () => {
  beforeEach(() => {
    localStorage.clear();
    api.fetchFuturesTicker.mockReset().mockResolvedValue({
      apiSymbol: "ETHUSDT",
      lastPrice: 100,
      priceChangePercent: 0,
      highPrice: 101,
      lowPrice: 99,
      quoteVolume: 1_000,
    });
    FakeWebSocket.instances = [];
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("ignores selected-market ticks without a position or open order", () => {
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));
    const accountBeforeTick = result.current.account;

    act(() => {
      result.current.applyMarketTick("BTCUSDT", 101);
    });

    expect(result.current.account).toBe(accountBeforeTick);
    expect(result.current.account.markPrices.BTCUSDT).toBeUndefined();
  });

  it("ignores duplicate marks for a held position without pending orders", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "BTCUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "CROSS",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        now: 1,
      });
    });
    setItem.mockClear();
    const accountBeforeDuplicate = result.current.account;

    act(() => {
      result.current.applyMarketTick("BTCUSDT", 100);
    });

    expect(result.current.account).toBe(accountBeforeDuplicate);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it("still processes a same-price tick when a pending order needs evaluation", () => {
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "BTCUSDT",
        side: "LONG",
        type: "LIMIT",
        marginMode: "CROSS",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        orderPrice: 100,
        now: 1,
      });
    });
    expect(result.current.account.openOrders).toHaveLength(1);

    act(() => {
      result.current.applyMarketTick("BTCUSDT", 100);
    });

    expect(result.current.account.openOrders).toHaveLength(0);
    expect(result.current.account.positions).toHaveLength(1);
  });

  it("debounces mark-only persistence and keeps the latest mark", () => {
    vi.useFakeTimers();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "BTCUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "CROSS",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        now: 1,
      });
    });
    setItem.mockClear();

    act(() => {
      result.current.applyMarketTick("BTCUSDT", 101);
      result.current.applyMarketTick("BTCUSDT", 102);
    });
    expect(setItem).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(249); });
    expect(setItem).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("spidertrade-demo-futures-v1") ?? "null").markPrices.BTCUSDT).toBe(102);
    setItem.mockRestore();
  });

  it("flushes the latest volatile mark on pagehide", () => {
    vi.useFakeTimers();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "BTCUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "CROSS",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        now: 1,
      });
      result.current.applyMarketTick("BTCUSDT", 101);
    });
    setItem.mockClear();

    act(() => { window.dispatchEvent(new Event("pagehide")); });

    expect(setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("spidertrade-demo-futures-v1") ?? "null").markPrices.BTCUSDT).toBe(101);
    act(() => { vi.advanceTimersByTime(500); });
    expect(setItem).toHaveBeenCalledTimes(1);
    setItem.mockRestore();
  });

  it("persists a state-changing action once", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));
    setItem.mockClear();

    act(() => {
      result.current.placeOrder({
        symbol: "BTCUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "CROSS",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        now: 1,
      });
    });

    expect(setItem).toHaveBeenCalledTimes(1);
    setItem.mockRestore();
  });

  it("serializes two immediate order submissions against the latest account", () => {
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));
    const order = {
      symbol: "BTCUSDT",
      side: "LONG" as const,
      type: "MARKET" as const,
      marginMode: "CROSS" as const,
      leverage: 2,
      margin: 100,
      markPrice: 100,
    };

    act(() => {
      result.current.placeOrder({ ...order, now: 1 });
      result.current.placeOrder({ ...order, now: 2 });
    });

    expect(result.current.account.positions).toHaveLength(2);
    expect(result.current.account.nextSequence).toBe(3);
    expect(new Set(result.current.account.positions.map((position) => position.id)).size).toBe(2);
    const persisted = JSON.parse(localStorage.getItem("spidertrade-demo-futures-v1") ?? "null") as { positions?: unknown[] };
    expect(persisted.positions).toHaveLength(2);
  });

  it("keeps a held non-selected symbol active through the delayed REST fallback", async () => {
    vi.useFakeTimers();
    api.fetchFuturesTicker.mockResolvedValue({
      apiSymbol: "ETHUSDT",
      lastPrice: 95,
      priceChangePercent: -5,
      highPrice: 101,
      lowPrice: 90,
      quoteVolume: 1_000,
    });
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "ETHUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "ISOLATED",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        stopLoss: 96,
        now: 1,
      });
    });

    await act(async () => { await vi.advanceTimersByTimeAsync(DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS); });
    expect(api.fetchFuturesTicker).toHaveBeenCalledWith("ETHUSDT", expect.any(Object));
    expect(result.current.account.positions).toHaveLength(0);
    expect(result.current.account.trades[0]).toMatchObject({ symbol: "ETHUSDT", reason: "STOP_LOSS", exitPrice: 95 });
    expect(api.fetchFuturesTicker).not.toHaveBeenCalledWith("BTCUSDT", expect.any(Object));
  });

  it("uses one deterministic combined stream for held symbols", () => {
    expect(demoTickerCombinedStreamUrl(["ETHUSDT", "BTCUSDT", "ethusdt"])).toBe(
      "wss://fstream.binance.com/market/stream?streams=btcusdt@ticker/ethusdt@ticker",
    );
    expect(demoTickerCombinedStreamUrl([])).toBeUndefined();
  });

  it("uses a combined-stream tick before the REST fallback window", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "ETHUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "ISOLATED",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        stopLoss: 96,
        now: 1,
      });
    });

    const socket = FakeWebSocket.instances.at(-1);
    expect(socket?.url).toBe("wss://fstream.binance.com/market/stream?streams=ethusdt@ticker");
    act(() => {
      socket?.onopen?.(new Event("open"));
      socket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        stream: "ethusdt@ticker",
        data: { s: "ETHUSDT", c: "95", P: "-5", h: "101", l: "90", q: "1000" },
      }) }));
    });

    expect(result.current.account.positions).toHaveLength(0);
    expect(result.current.account.trades[0]).toMatchObject({ symbol: "ETHUSDT", reason: "STOP_LOSS", exitPrice: 95 });
    await act(async () => { await vi.advanceTimersByTimeAsync(DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS * 2); });
    expect(api.fetchFuturesTicker).not.toHaveBeenCalled();
  });

  it("falls back only for a stale member when another combined-stream ticker remains live", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    api.fetchFuturesTicker.mockResolvedValue({
      apiSymbol: "ETHUSDT",
      lastPrice: 95,
      priceChangePercent: -5,
      highPrice: 101,
      lowPrice: 90,
      quoteVolume: 1_000,
    });
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      for (const symbol of ["ETHUSDT", "SOLUSDT"]) {
        result.current.placeOrder({
          symbol,
          side: "LONG",
          type: "MARKET",
          marginMode: "ISOLATED",
          leverage: 2,
          margin: 100,
          markPrice: 100,
          now: symbol === "ETHUSDT" ? 1 : 2,
        });
      }
    });

    const socket = FakeWebSocket.instances.at(-1);
    act(() => {
      socket?.onopen?.(new Event("open"));
      socket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        stream: "solusdt@ticker",
        data: { s: "SOLUSDT", c: "100", P: "0", h: "101", l: "99", q: "1000" },
      }) }));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS * 2); });

    expect(api.fetchFuturesTicker).toHaveBeenCalledWith("ETHUSDT", expect.any(Object));
    expect(api.fetchFuturesTicker).not.toHaveBeenCalledWith("SOLUSDT", expect.any(Object));
  });

  it("ignores a queued stale-socket tick after a reconnect", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "ETHUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "ISOLATED",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        stopLoss: 96,
        now: 1,
      });
    });
    const firstSocket = FakeWebSocket.instances.at(-1);
    act(() => firstSocket?.onclose?.(new CloseEvent("close")));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    const secondSocket = FakeWebSocket.instances.at(-1);
    expect(secondSocket).not.toBe(firstSocket);

    act(() => {
      firstSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        stream: "ethusdt@ticker",
        data: { s: "ETHUSDT", c: "95", P: "-5", h: "101", l: "90", q: "1000" },
      }) }));
    });
    expect(result.current.account.positions).toHaveLength(1);

    act(() => {
      secondSocket?.onopen?.(new Event("open"));
      secondSocket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        stream: "ethusdt@ticker",
        data: { s: "ETHUSDT", c: "95", P: "-5", h: "101", l: "90", q: "1000" },
      }) }));
    });
    expect(result.current.account.positions).toHaveLength(0);
    expect(result.current.account.trades[0]).toMatchObject({ reason: "STOP_LOSS", exitPrice: 95 });
  });

  it("does not let a delayed REST fallback overwrite a newer live ticker", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-13T00:00:00.000Z"));
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const pendingRest = deferred<{
      apiSymbol: string;
      lastPrice: number;
      priceChangePercent: number;
      highPrice: number;
      lowPrice: number;
      quoteVolume: number;
    }>();
    api.fetchFuturesTicker.mockReturnValue(pendingRest.promise);
    const { result } = renderHook(() => useDemoFutures("BTCUSDT", 100));

    act(() => {
      result.current.placeOrder({
        symbol: "ETHUSDT",
        side: "LONG",
        type: "MARKET",
        marginMode: "ISOLATED",
        leverage: 2,
        margin: 100,
        markPrice: 100,
        stopLoss: 96,
        now: 1,
      });
    });
    const socket = FakeWebSocket.instances.at(-1);
    act(() => socket?.onopen?.(new Event("open")));
    await act(async () => { await vi.advanceTimersByTimeAsync(DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    act(() => {
      socket?.onmessage?.(new MessageEvent("message", { data: JSON.stringify({
        stream: "ethusdt@ticker",
        data: { s: "ETHUSDT", c: "100", P: "0", h: "101", l: "99", q: "1000" },
      }) }));
    });
    await act(async () => pendingRest.resolve({
      apiSymbol: "ETHUSDT",
      lastPrice: 95,
      priceChangePercent: -5,
      highPrice: 101,
      lowPrice: 90,
      quoteVolume: 1_000,
    }));

    expect(result.current.account.positions).toHaveLength(1);
    expect(result.current.account.trades).toHaveLength(0);
    expect(result.current.account.markPrices.ETHUSDT).toBe(100);
  });
});
