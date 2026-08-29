import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import { calculateAnchoredVwap } from "./anchored-vwap";

const minute = 60_000;
const flat = (index: number, price: number, volume: number, closed = true): Candle => ({
  openTime: index * minute,
  closeTime: (index + 1) * minute,
  open: price,
  high: price,
  low: price,
  close: price,
  volume,
  closed,
});

const context = (candles: readonly Candle[], asOfCloseTime = candles.filter((item) => item.closed).at(-1)?.closeTime ?? 0): AnalysisContext => ({
  symbol: "BTCUSDT",
  timeframe: "1H",
  timeframeRole: "PRIMARY_THESIS",
  candles,
  asOfCloseTime,
  tickSize: 0.1,
});

describe("anchored VWAP", () => {
  it("calculates volume-weighted value and deviation bands from an exact custom anchor", () => {
    const candles = [flat(0, 10, 1), flat(1, 11, 1), flat(2, 12, 2)];
    const snapshot = calculateAnchoredVwap(context(candles), {
      anchor: { type: "CUSTOM", closeTime: candles[0].closeTime },
      bandMultipliers: [1, 2],
    });
    expect(snapshot.payload?.current).toBeCloseTo(11.25, 10);
    expect(snapshot.payload?.anchorCloseTime).toBe(candles[0].closeTime);
    expect(snapshot.payload?.upperBands).toHaveLength(2);
    expect(snapshot.payload?.lowerBands).toHaveLength(2);
    expect(snapshot.payload?.points.map((point) => point.closeTime)).toEqual(candles.map((item) => item.closeTime));
  });

  it("selects automatic anchors using only candles available at the cutoff", () => {
    const candles = [flat(0, 10, 1), flat(1, 15, 2), flat(2, 12, 10), flat(3, 20, 1)];
    const early = calculateAnchoredVwap(context(candles.slice(0, 3)), {
      anchor: { type: "HIGHEST_HIGH", lookback: 10 },
      bandMultipliers: [1],
    });
    const later = calculateAnchoredVwap(context(candles), {
      anchor: { type: "HIGHEST_HIGH", lookback: 10 },
      bandMultipliers: [1],
    });
    expect(early.payload?.anchorCloseTime).toBe(candles[1].closeTime);
    expect(later.payload?.anchorCloseTime).toBe(candles[3].closeTime);
  });

  it("uses latest candle to break equal-extreme ties deterministically", () => {
    const candles = [flat(0, 10, 1), flat(1, 15, 1), flat(2, 15, 1)];
    const snapshot = calculateAnchoredVwap(context(candles), {
      anchor: { type: "HIGHEST_HIGH", lookback: 10 },
      bandMultipliers: [1],
    });
    expect(snapshot.payload?.anchorCloseTime).toBe(candles[2].closeTime);
  });

  it("ignores forming candles and preserves batch/incremental parity", () => {
    const candles = [flat(0, 10, 1), flat(1, 11, 2), flat(2, 12, 3)];
    const policy = { anchor: { type: "HIGHEST_VOLUME" as const, lookback: 10 }, bandMultipliers: [1, 2] };
    const batch = calculateAnchoredVwap(context(candles), policy);
    const forming = flat(3, 1000, 1_000, false);
    const withForming = calculateAnchoredVwap(context([...candles, forming], forming.closeTime), policy);
    expect(withForming.payload).toEqual(batch.payload);
    const incremental = candles.map((_, index) => calculateAnchoredVwap(context(candles.slice(0, index + 1)), policy));
    expect(incremental.at(-1)?.payload).toEqual(batch.payload);
  });

  it("fails closed when custom anchor is unavailable or total volume is zero", () => {
    const candles = [flat(0, 10, 0), flat(1, 11, 0)];
    expect(calculateAnchoredVwap(context(candles), {
      anchor: { type: "CUSTOM", closeTime: 999_999 },
      bandMultipliers: [1],
    }).payload).toBeNull();
    expect(calculateAnchoredVwap(context(candles), {
      anchor: { type: "CUSTOM", closeTime: candles[0].closeTime },
      bandMultipliers: [1],
    }).payload).toBeNull();
  });
});
