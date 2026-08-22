import { describe, expect, it } from "vitest";
import { analyzeHorizontalZones, analyzeStructure, analyzeVolatilityRegime, previousCalendarHighLow, previousHighLow, type StructureSnapshot } from "./structure-hierarchy";
import type { Candle } from "@/core/types";

const candle = (index: number, low: number, high: number, close = (low + high) / 2, closed = true): Candle => ({ openTime: index * 10, closeTime: index * 10 + 1, open: close, high, low, close, volume: 1, closed });
const context = (candles: readonly Candle[]) => ({ symbol: "BTC", timeframe: "1H", timeframeRole: "PRIMARY_THESIS" as const, candles, asOfCloseTime: candles.at(-1)?.closeTime ?? 0, tickSize: 0.1 });

describe("structure hierarchy", () => {
  it("excludes forming candles from structure events", () => {
    const closed = [candle(0, 9, 10), candle(1, 8, 12), candle(2, 9, 10), candle(3, 9, 10), candle(4, 9, 10), candle(5, 9, 10), candle(6, 9, 10), candle(7, 9, 10)];
    const forming = [...closed, candle(8, 11, 14, 14, false)];
    expect(analyzeStructure(context(forming)).payload?.events).toEqual(analyzeStructure(context(closed)).payload?.events);
  });
  it("produces stable unique IDs for broken pivots", () => {
    const bars = Array.from({ length: 14 }, (_, index) => { const close = index > 8 ? 16 : 9; return candle(index, index === 4 ? 5 : 8, Math.max(index === 4 ? 15 : 10, close), close); });
    const first = analyzeStructure(context(bars)).payload?.events ?? [];
    const second = analyzeStructure(context(bars)).payload?.events ?? [];
    expect(first.map((event) => event.id)).toEqual(second.map((event) => event.id));
    expect(new Set(first.map((event) => event.id)).size).toBe(first.length);
  });
  it("does not retest on the break candle", () => {
    const bars = Array.from({ length: 14 }, (_, index) => { const close = index > 8 ? 16 : 9; return candle(index, index === 4 ? 5 : 8, Math.max(index === 4 ? 15 : 10, close), close); });
    const events = analyzeStructure(context(bars)).payload?.events ?? [];
    expect(events.every((event) => event.retestCloseTime === undefined || event.retestCloseTime > event.breakCloseTime)).toBe(true);
  });
  it("requires a close beyond pivot, not only a wick", () => {
    const bars = Array.from({ length: 14 }, (_, index) => { const close = index === 10 ? 9 : 9.5; return candle(index, index === 4 ? 5 : 8, index === 4 ? 15 : index === 10 ? 16 : 10, close); });
    expect(analyzeStructure(context(bars)).payload?.events.some((event) => event.direction === "BULLISH")).toBe(false);
  });
  it("keeps retest state deterministic", () => {
    const bars = Array.from({ length: 14 }, (_, index) => { const close = index > 8 ? 16 : 9; return candle(index, index === 4 ? 5 : 8, Math.max(index === 4 ? 15 : 10, close), close); });
    const tested = [...bars, candle(14, 8, 16, 9)];
    expect(analyzeStructure(context(tested)).payload?.events).toEqual(analyzeStructure(context(tested)).payload?.events);
  });
  it("uses the latest grouped pivot confirmation as the zone formation cutoff", () => {
    const bars = Array.from({ length: 4 }, (_, index) => candle(index, 99, 101, 100));
    const structure: StructureSnapshot = {
      direction: "TRANSITION",
      pivots: [
        { id: "low:1", kind: "LOW", price: 100, index: 0, confirmedAtIndex: 1, confirmedAtCloseTime: 11 },
        { id: "low:2", kind: "LOW", price: 100.05, index: 2, confirmedAtIndex: 3, confirmedAtCloseTime: 31 },
        { id: "low:future", kind: "LOW", price: 100.02, index: 3, confirmedAtIndex: 4, confirmedAtCloseTime: 41 },
      ],
      events: [],
    };
    const zones = analyzeHorizontalZones(context(bars), structure, 0.1).payload;
    expect(zones).toHaveLength(1);
    expect(zones?.[0].touches).toBe(2);
    expect(zones?.[0].formationCloseTime).toBe(31);
  });
  it("rejects an invalid pivot window", () => expect(() => analyzeStructure(context([candle(0, 9, 10)]), 0)).toThrow("positive integer"));
});

describe("volatility and period helpers", () => {
  it("reports compression when the recent ATR contracts materially", () => {
    const wide = Array.from({ length: 4 }, (_, index) => candle(index, 0, 10, 5));
    const narrow = Array.from({ length: 4 }, (_, offset) => candle(offset + 4, 4, 6, 5));
    expect(analyzeVolatilityRegime(context([...wide, ...narrow]), 4).payload?.state).toBe("COMPRESSION");
  });
  it("rejects a zero previous-period duration", () => expect(() => previousHighLow(context([candle(0, 9, 10)]), 0)).toThrow("periodMs"));
  it("uses Binance Monday-to-Sunday UTC boundaries for the previous week", () => {
    const at = (timestamp: string, low: number, high: number): Candle => {
      const closeTime = Date.parse(timestamp);
      return { openTime: closeTime - 60_000, closeTime, open: (low + high) / 2, high, low, close: (low + high) / 2, volume: 1, closed: true };
    };
    const candles = [
      at("2026-02-22T23:00:00.000Z", 1, 999),
      at("2026-02-23T01:00:00.000Z", 90, 110),
      at("2026-03-01T23:00:00.000Z", 80, 120),
      at("2026-03-02T01:00:00.000Z", 2, 998),
    ];
    const result = previousCalendarHighLow({
      ...context(candles),
      asOfCloseTime: Date.parse("2026-03-02T12:00:00.000Z"),
    }, "WEEK");
    expect(result.payload).toEqual({ high: 120, low: 80 });
  });

  it("uses real UTC calendar months across a year boundary", () => {
    const at = (timestamp: string, low: number, high: number): Candle => {
      const closeTime = Date.parse(timestamp);
      return { openTime: closeTime - 60_000, closeTime, open: (low + high) / 2, high, low, close: (low + high) / 2, volume: 1, closed: true };
    };
    const candles = [
      at("2025-11-30T23:00:00.000Z", 1, 999),
      at("2025-12-01T01:00:00.000Z", 70, 130),
      at("2025-12-31T23:00:00.000Z", 60, 140),
      at("2026-01-01T01:00:00.000Z", 2, 998),
    ];
    const result = previousCalendarHighLow({
      ...context(candles),
      asOfCloseTime: Date.parse("2026-01-15T12:00:00.000Z"),
    }, "MONTH");
    expect(result.payload).toEqual({ high: 140, low: 60 });
  });
});
