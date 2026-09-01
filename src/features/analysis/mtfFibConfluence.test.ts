import { describe, expect, it } from "vitest";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { AutoFibSnapshot } from "@/auto-fib";
import { evaluateMtfFibSnapshot, inferPrimaryFibCutoff, otherTimeframeFibSnapshotSources } from "./mtfFibConfluence";

const snapshot = (timeframe: string): AutoFibSnapshot => ({
  snapshotId: `fib:${timeframe}`,
  anchorVersion: 1,
  symbol: "BTCUSDT",
  timeframe,
  profile: { analysisType: "standard", profileVersion: "v1" },
  input: "wick",
  orientation: "movement-direction",
  direction: "bullish",
  start: { index: 1, time: 1, price: 90, kind: "low", confirmedAtIndex: 2 },
  end: { index: 3, time: 3, price: 110, kind: "high", confirmedAtIndex: 4 },
  levels: [
    { ratio: 0.5, rawPrice: 100, displayPrice: 100, role: "retracement" },
    { ratio: 0.618, rawPrice: 97.64, displayPrice: 97.64, role: "retracement" },
  ],
  calculatedAt: 10,
  sourceBarCutoffIndex: 9,
  completionPolicyId: "test",
});

const closed = (closeTime: number): BinanceFuturesKline => ({
  openTime: closeTime - 59_999,
  closeTime,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed: true,
});

function structuralSeries(): BinanceFuturesKline[] {
  const hour = 60 * 60 * 1_000;
  return Array.from({ length: 70 }, (_, index) => {
    const center = index <= 20
      ? 120 - index
      : index <= 40
        ? 100 + (index - 20) * 2.5
        : 150 - (index - 40);
    return {
      openTime: index * hour,
      closeTime: (index + 1) * hour - 1,
      open: center,
      high: center + 1,
      low: center - 1,
      close: center,
      volume: 1,
      isClosed: true,
    };
  });
}

describe("MTF Fib confluence sources", () => {
  it("does not allow the primary Fib snapshot to reinforce itself", () => {
    expect(otherTimeframeFibSnapshotSources(snapshot("4H"), "4H")).toEqual([]);
  });

  it("maps a different-timeframe Fib snapshot to explicit MTF evidence", () => {
    expect(otherTimeframeFibSnapshotSources(snapshot("1D"), "4H")).toEqual([
      { source: "other-timeframe-fib", timeframe: "1D", price: 100, strength: 1, referenceId: "fib:1D:0.5" },
      { source: "other-timeframe-fib", timeframe: "1D", price: 97.64, strength: 1, referenceId: "fib:1D:0.618" },
    ]);
  });

  it("freezes lower-timeframe evidence to the last completed primary candle", () => {
    const hour = 60 * 60 * 1_000;
    const dayStart = Date.UTC(2026, 7, 31, 0, 0, 0, 0);
    const lowerLatest = dayStart + 9 * hour - 1;
    expect(inferPrimaryFibCutoff("4H", [{ timeframe: "1H", candles: [closed(lowerLatest)] }]))
      .toBe(dayStart + 8 * hour - 1);
  });

  it("uses Binance Monday alignment for weekly primary cutoffs", () => {
    const sundayClose = Date.UTC(2026, 7, 30, 23, 59, 59, 999);
    expect(inferPrimaryFibCutoff("1W", [{ timeframe: "1D", candles: [closed(sundayClose)] }]))
      .toBe(sundayClose);
  });

  it("propagates the selected analysis type into secondary-timeframe Auto Fib", () => {
    const candles = structuralSeries();
    const series = { timeframe: "1H" as const, candles };
    const instrument = { symbol: "BTCUSDT", tickSize: 0.1, displayDecimals: 1 };
    const cutoff = candles.at(-1)!.closeTime;

    const enhanced = evaluateMtfFibSnapshot(instrument, series, cutoff, "wick", "enhanced");
    const original = evaluateMtfFibSnapshot(instrument, series, cutoff, "wick", "original");

    expect(enhanced?.profile.analysisType).toBe("enhanced");
    expect(original?.profile.analysisType).toBe("original");
    expect(enhanced?.snapshotId).not.toBe(original?.snapshotId);
  });
});
