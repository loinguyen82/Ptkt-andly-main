import { describe, expect, it, vi } from "vitest";
import { LiveMarketStore } from "./live-market-store";

const ticker = (apiSymbol: string, lastPrice: number) => ({
  apiSymbol,
  lastPrice,
  priceChangePercent: 1,
  highPrice: lastPrice + 1,
  lowPrice: lastPrice - 1,
  quoteVolume: 100,
});

describe("LiveMarketStore", () => {
  it("publishes the newest ticker per symbol", () => {
    const store = new LiveMarketStore();
    store.publishTicker(ticker("BTCUSDT", 100), 10);
    store.publishTicker(ticker("BTCUSDT", 101), 20);

    expect(store.getSnapshot("BTCUSDT").ticker?.lastPrice).toBe(101);
    expect(store.getSnapshot("BTCUSDT").receivedAt).toBe(20);
  });

  it("rejects an older ticker that arrives after a newer one", () => {
    const store = new LiveMarketStore();
    store.publishTicker(ticker("BTCUSDT", 101), 20);
    store.publishTicker(ticker("BTCUSDT", 99), 10);

    expect(store.getSnapshot("BTCUSDT").ticker?.lastPrice).toBe(101);
    expect(store.getSnapshot("BTCUSDT").revision).toBe(1);
  });

  it("notifies only subscribers for the matching symbol", () => {
    const store = new LiveMarketStore();
    const btcListener = vi.fn();
    const ethListener = vi.fn();
    store.subscribe("BTCUSDT", btcListener);
    store.subscribe("ETHUSDT", ethListener);

    store.publishTicker(ticker("BTCUSDT", 100), 10);

    expect(btcListener).toHaveBeenCalledOnce();
    expect(ethListener).not.toHaveBeenCalled();
  });

  it("supports an imperative all-symbol lane without React state", () => {
    const store = new LiveMarketStore();
    const listener = vi.fn();
    store.subscribeAll(listener);

    const published = store.publishTicker(ticker("BTCUSDT", 100), 10);

    expect(listener).toHaveBeenCalledWith(published);
  });
});
