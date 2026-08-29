import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import { calculateAnchoredVwap } from "./anchored-vwap";
import { calculateAnchoredVolumeProfile } from "./anchored-volume-profile";
import { calculateVolumeProfile } from "./volume";

const minute = 60_000;
const candle = (index: number, low: number, high: number, volume: number, closed = true): Candle => ({
  openTime: index * minute,
  closeTime: (index + 1) * minute - 1,
  open: low,
  high,
  low,
  close: high,
  volume,
  closed,
});
const context = (candles: readonly Candle[], asOfCloseTime = candles.filter((item) => item.closed).at(-1)?.closeTime ?? 0): AnalysisContext => ({
  symbol: "BTCUSDT",
  timeframe: "1H",
  timeframeRole: "PRIMARY_THESIS",
  candles,
  asOfCloseTime,
  tickSize: 0.5,
});

describe("anchored volume profile", () => {
  it("reuses the anchored VWAP resolver for automatic anchors", () => {
    const candles = [
      candle(0, 10, 11, 10),
      candle(1, 11, 16, 20),
      candle(2, 12, 14, 100),
      candle(3, 13, 15, 30),
    ];
    const anchor = { type: "HIGHEST_VOLUME" as const, lookback: 10 };
    const anchoredProfile = calculateAnchoredVolumeProfile(context(candles), { anchor });
    const anchoredVwap = calculateAnchoredVwap(context(candles), { anchor, bandMultipliers: [1] });

    expect(anchoredProfile.payload?.anchorCloseTime).toBe(anchoredVwap.payload?.anchorCloseTime);
    expect(anchoredProfile.payload?.anchorIndex).toBe(anchoredVwap.payload?.anchorIndex);
  });

  it("matches the existing Volume Profile calculator on the anchored slice", () => {
    const candles = [
      candle(0, 5, 7, 10),
      candle(1, 10, 12, 30),
      candle(2, 11, 14, 50),
      candle(3, 12, 15, 20),
    ];
    const anchor = { type: "CUSTOM" as const, closeTime: candles[1].closeTime };
    const anchored = calculateAnchoredVolumeProfile(context(candles), { anchor, binCount: 8, valueFraction: 0.7 });
    const expected = calculateVolumeProfile(context(candles.slice(1)), { binCount: 8, valueFraction: 0.7 });

    expect(anchored.payload?.poc).toBe(expected.payload?.poc);
    expect(anchored.payload?.valueArea).toEqual(expected.payload?.valueArea);
    expect(anchored.payload?.nodes).toEqual(expected.payload?.nodes);
    expect(anchored.payload?.bins).toEqual(expected.payload?.bins);
  });

  it("keeps complete lower-timeframe allocation after the anchor", () => {
    const primary = [
      { ...candle(0, 10, 20, 100), openTime: 0, closeTime: 99 },
      { ...candle(1, 20, 30, 100), openTime: 100, closeTime: 199 },
    ];
    const lower = [
      { ...candle(0, 10, 15, 10), openTime: 0, closeTime: 49 },
      { ...candle(0, 15, 20, 10), openTime: 50, closeTime: 99 },
      { ...candle(1, 20, 25, 10), openTime: 100, closeTime: 149 },
      { ...candle(1, 25, 30, 90), openTime: 150, closeTime: 199 },
    ];
    const anchored = calculateAnchoredVolumeProfile(
      { ...context(primary), asOfCloseTime: 199 },
      { anchor: { type: "CUSTOM", closeTime: 199 }, lowerCandles: lower },
    );

    expect(anchored.payload?.allocation).toBe("LOWER_TIMEFRAME");
    expect(anchored.payload?.lowerCoverage).toBe(1);
    expect(anchored.payload?.anchorIndex).toBe(1);
  });

  it("ignores forming primary and lower-timeframe candles", () => {
    const closed = [candle(0, 10, 11, 10), candle(1, 11, 13, 20), candle(2, 12, 14, 30)];
    const policy = { anchor: { type: "HIGHEST_HIGH" as const, lookback: 10 } };
    const baseline = calculateAnchoredVolumeProfile(context(closed), policy);
    const forming = candle(3, 1, 1_000, 1_000_000, false);
    const withForming = calculateAnchoredVolumeProfile(context([...closed, forming], forming.closeTime), policy);

    expect(withForming.payload).toEqual(baseline.payload);
  });

  it("fails closed for an unavailable custom anchor or zero exchange volume", () => {
    const candles = [candle(0, 10, 11, 0), candle(1, 11, 12, 0)];
    expect(calculateAnchoredVolumeProfile(context(candles), {
      anchor: { type: "CUSTOM", closeTime: 999_999 },
    }).payload).toBeNull();
    expect(calculateAnchoredVolumeProfile(context(candles), {
      anchor: { type: "CUSTOM", closeTime: candles[0].closeTime },
    }).payload).toBeNull();
  });

  it("validates profile and anchor options", () => {
    const candles = [candle(0, 10, 11, 1)];
    expect(() => calculateAnchoredVolumeProfile(context(candles), { anchor: { type: "HIGHEST_HIGH", lookback: 0 } })).toThrow("lookback");
    expect(() => calculateAnchoredVolumeProfile(context(candles), { anchor: { type: "HIGHEST_HIGH", lookback: 1 }, binCount: 0 })).toThrow("binCount");
    expect(() => calculateAnchoredVolumeProfile(context(candles), { anchor: { type: "HIGHEST_HIGH", lookback: 1 }, valueFraction: 2 })).toThrow("valueFraction");
  });
});