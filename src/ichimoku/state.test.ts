import { describe, expect, it } from "vitest";
import { analyzeIchimoku } from "./engine";
import { IchimokuSnapshotStore } from "./snapshots";
import { TimeframeStateStore } from "./timeframe-state";

function candles(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    time: index,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    isClosed: true,
  }));
}

describe("Ichimoku state stores", () => {
  it("prevents an older snapshot from overwriting the current snapshot", () => {
    const store = new IchimokuSnapshotStore();
    const newer = analyzeIchimoku({ symbol: "BTCUSDT", timeframe: "1H", candles: candles(10) });
    const older = analyzeIchimoku({ symbol: "BTCUSDT", timeframe: "1H", candles: candles(9) });
    store.publish(newer);
    expect(() => store.publish(older)).toThrow(/older/);
  });

  it("only requests updates for a newer closed candle", () => {
    const store = new TimeframeStateStore<number>();
    store.set({ symbol: "BTCUSDT", timeframe: "1H", candles: [1], lastClosedTime: 10 });
    expect(store.shouldUpdate("BTCUSDT", "1H", 9)).toBe(false);
    expect(store.shouldUpdate("BTCUSDT", "1H", 10)).toBe(false);
    expect(store.shouldUpdate("BTCUSDT", "1H", 11)).toBe(true);
    expect(() => store.set({ symbol: "BTCUSDT", timeframe: "1H", candles: [], lastClosedTime: 9 })).toThrow(/older/);
  });
});
