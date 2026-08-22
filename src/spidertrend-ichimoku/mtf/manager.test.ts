import { describe, expect, it } from "vitest";
import type { Candle, Timeframe } from "../types";
import { timeframeToMs } from "./timeframe";
import { MultiTimeframeIchimokuManager } from "./manager";

function candles(timeframe: Timeframe, count = 10, symbol = "BTCUSDT"): Candle[] {
  const interval = timeframeToMs(timeframe);
  return Array.from({ length: count }, (_, index) => ({
    symbol,
    timeframe,
    openTime: index * interval,
    closeTime: (index + 1) * interval - 1,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    isClosed: true,
  }));
}

describe("MultiTimeframeIchimokuManager", () => {
  it("refreshes existing snapshots when another timeframe becomes available", () => {
    const manager = new MultiTimeframeIchimokuManager();
    manager.seed("BTCUSDT", "1H", candles("1H", 40));
    manager.seed("BTCUSDT", "4H", candles("4H"));

    expect(manager.getSnapshot("BTCUSDT", "1H")?.timeframeContext)
      .toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "4H" })]));
    expect(manager.getSnapshot("BTCUSDT", "4H")?.timeframeContext)
      .toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "1H" })]));
    expect(manager.getSnapshot("BTCUSDT", "1H")?.explanation.mtfNarrative).toContain("trung tính");
  });

  it("filters future MTF context during out-of-order updates until the consumer catches up", () => {
    const manager = new MultiTimeframeIchimokuManager();
    const hourly = candles("1H", 12);
    const fourHourly = candles("4H", 3);

    manager.seedMany("BTCUSDT", [
      { timeframe: "1H", candles: hourly.slice(0, 10) },
      { timeframe: "4H", candles: fourHourly.slice(0, 2) },
    ]);

    expect(manager.getSnapshot("BTCUSDT", "1H")?.timeframeContext)
      .toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "4H" })]));

    manager.ingestClosedCandle(fourHourly[2]!);

    expect(manager.getSnapshot("BTCUSDT", "1H")?.timeframeContext)
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "4H" })]));
    expect(manager.getSnapshot("BTCUSDT", "4H")?.timeframeContext)
      .toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "1H" })]));

    manager.ingestClosedCandle(hourly[10]!);
    expect(manager.getSnapshot("BTCUSDT", "1H")?.timeframeContext)
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "4H" })]));

    manager.ingestClosedCandle(hourly[11]!);
    expect(manager.getSnapshot("BTCUSDT", "1H")?.timeframeContext)
      .toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "4H" })]));
  });

  it("does not expose its mutable candle buffer", () => {
    const manager = new MultiTimeframeIchimokuManager();
    manager.seed("BTCUSDT", "1H", candles("1H"));
    const copy = manager.getCandles("BTCUSDT", "1H") as Candle[];
    copy.pop();
    expect(manager.getCandles("BTCUSDT", "1H")).toHaveLength(10);
  });

  it("atomically replaces the active timeframe set without leaking an old selection", () => {
    const manager = new MultiTimeframeIchimokuManager();
    manager.seedMany("BTCUSDT", [
      { timeframe: "1H", candles: candles("1H"), tickSize: 0.1 },
      { timeframe: "4H", candles: candles("4H"), tickSize: 0.1 },
    ]);
    manager.seedMany("BTCUSDT", [
      { timeframe: "15M", candles: candles("15M"), tickSize: 0.1 },
      { timeframe: "4H", candles: candles("4H"), tickSize: 0.1 },
    ]);

    expect(manager.getSnapshot("BTCUSDT", "1H")).toBeUndefined();
    expect(manager.getSnapshot("BTCUSDT", "4H")?.timeframeContext)
      .toEqual(expect.arrayContaining([expect.objectContaining({ timeframe: "15M" })]));
  });

  it("validates retention and seed inputs", () => {
    expect(() => new MultiTimeframeIchimokuManager({}, 0)).toThrow(/maxCandles/);
    expect(() => new MultiTimeframeIchimokuManager({}, 2_000, 0)).toThrow(/maxSymbols/);
    const manager = new MultiTimeframeIchimokuManager();
    expect(() => manager.seed("BTCUSDT", "1H", [])).toThrow(/cannot be empty/);
  });

  it("evicts the least-recently-used symbol while retaining active and new symbols", () => {
    const manager = new MultiTimeframeIchimokuManager({}, 2_000, 2);
    manager.seed("BTCUSDT", "1H", candles("1H", 10, "BTCUSDT"));
    manager.seed("ETHUSDT", "1H", candles("1H", 10, "ETHUSDT"));
    expect(manager.getSnapshot("BTCUSDT", "1H")?.symbol).toBe("BTCUSDT");

    manager.seed("SOLUSDT", "1H", candles("1H", 10, "SOLUSDT"));

    expect(manager.getSnapshot("ETHUSDT", "1H")).toBeUndefined();
    expect(manager.getSnapshot("BTCUSDT", "1H")?.symbol).toBe("BTCUSDT");
    expect(manager.getSnapshot("SOLUSDT", "1H")?.symbol).toBe("SOLUSDT");
  });
});
