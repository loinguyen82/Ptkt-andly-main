import { describe, expect, it } from "vitest";
import { assessParticipation, calculateVolumeProfile } from "./volume";
import type { Candle } from "@/core/types";
const candle = (index: number, low: number, high: number, volume: number, closed = true): Candle => ({ openTime: index * 10, closeTime: index * 10 + 1, open: low, high, low, close: high, volume, closed });
const context = (candles: readonly Candle[]) => ({ symbol: "BTC", timeframe: "1H", timeframeRole: "PRIMARY_THESIS" as const, candles, asOfCloseTime: candles.at(-1)?.closeTime ?? 0, tickSize: 1 });
describe("volume profile", () => {
  it("uses deterministic primary-range fallback", () => { const result = calculateVolumeProfile(context([candle(0, 10, 14, 10), candle(1, 11, 15, 20)])); expect(result.payload?.allocation).toBe("PRIMARY_RANGE_FALLBACK"); expect(result.payload?.poc).not.toBeNull(); });
  it("uses complete, contiguous lower-timeframe allocation", () => {
    const primary = [{ ...candle(0, 10, 20, 100), openTime: 0, closeTime: 99 }];
    const lower = [
      { ...candle(0, 10, 12, 10), openTime: 0, closeTime: 49 },
      { ...candle(5, 18, 20, 90), openTime: 50, closeTime: 99 },
    ];
    const result = calculateVolumeProfile(context(primary), { lowerCandles: lower });
    expect(result.payload?.allocation).toBe("LOWER_TIMEFRAME");
    expect(result.payload?.lowerCoverage).toBe(1);
  });
  it("measures lower coverage by actual duration instead of primary-bar presence", () => {
    const primary = [{ ...candle(0, 10, 20, 100), openTime: 0, closeTime: 99 }];
    const sparse = [
      { ...candle(0, 10, 12, 10), openTime: 0, closeTime: 4 },
      { ...candle(9.5, 18, 20, 90), openTime: 95, closeTime: 99 },
    ];
    const result = calculateVolumeProfile(context(primary), { lowerCandles: sparse });
    expect(result.payload?.allocation).toBe("PRIMARY_RANGE_FALLBACK");
    expect(result.payload?.lowerCoverage).toBeCloseTo(0.1);
  });
  it("falls back when high-duration lower coverage contains an internal gap", () => {
    const primary = [{ ...candle(0, 10, 20, 100), openTime: 0, closeTime: 99 }];
    const gapped = [
      { ...candle(0, 10, 12, 10), openTime: 0, closeTime: 48 },
      { ...candle(5.1, 18, 20, 90), openTime: 51, closeTime: 99 },
    ];
    const result = calculateVolumeProfile(context(primary), { lowerCandles: gapped });
    expect(result.payload?.lowerCoverage).toBeCloseTo(0.98);
    expect(result.payload?.allocation).toBe("PRIMARY_RANGE_FALLBACK");
  });
  it("returns unavailable with no exchange volume", () => expect(calculateVolumeProfile(context([candle(0, 10, 11, 0)])).payload?.source).toBe("UNAVAILABLE"));
  it("excludes forming primary candles", () => { const closed = [candle(0, 10, 12, 10)]; const forming = [...closed, candle(1, 100, 200, 100, false)]; expect(calculateVolumeProfile(context(forming)).payload?.bins).toEqual(calculateVolumeProfile(context(closed)).payload?.bins); });
  it("falls back when lower timeframe coverage is incomplete", () => { const primary = [candle(0, 10, 20, 100), candle(1, 20, 30, 100)]; const lower = [candle(0, 10, 20, 100)]; expect(calculateVolumeProfile(context(primary), { lowerCandles: lower }).payload?.allocation).toBe("PRIMARY_RANGE_FALLBACK"); });
  it("produces deterministic tick-aligned HVN/LVN nodes", () => { const bars = [candle(0, 10.1, 10.9, 10), candle(1, 11.1, 11.9, 100), candle(2, 12.1, 12.9, 5), candle(3, 13.1, 13.9, 80)]; const first = calculateVolumeProfile({ ...context(bars), tickSize: 0.5 }).payload; const second = calculateVolumeProfile({ ...context(bars), tickSize: 0.5 }).payload; expect(first?.bins).toEqual(second?.bins); expect(first?.nodes).toEqual(second?.nodes); });
  it("keeps a flat but traded market available as one bin", () => { const flat = { ...candle(0, 10, 10, 100), open: 10, close: 10 }; const result = calculateVolumeProfile(context([flat])); expect(result.payload?.source).toBe("EXCHANGE_VOLUME"); expect(result.payload?.bins).toHaveLength(1); expect(result.payload?.bins[0].volume).toBe(100); });
  it("includes lower candles and tick size in snapshot identity", () => {
    const primary = [{ ...candle(0, 10, 20, 100), openTime: 0, closeTime: 99 }];
    const lower = [
      { ...candle(0, 10, 12, 10), openTime: 0, closeTime: 49 },
      { ...candle(5, 18, 20, 90), openTime: 50, closeTime: 99 },
    ];
    const baseline = calculateVolumeProfile(context(primary), { lowerCandles: lower });
    const changedLower = calculateVolumeProfile(context(primary), {
      lowerCandles: [{ ...lower[0], volume: 11 }, lower[1]],
    });
    const changedTick = calculateVolumeProfile(
      { ...context(primary), tickSize: 0.5 },
      { lowerCandles: lower },
    );
    expect(changedLower.snapshotId).not.toBe(baseline.snapshotId);
    expect(changedTick.snapshotId).not.toBe(baseline.snapshotId);
  });
  it("validates profile options", () => { expect(() => calculateVolumeProfile(context([candle(0, 10, 11, 1)]), { binCount: 0 })).toThrow("binCount"); expect(() => calculateVolumeProfile(context([candle(0, 10, 11, 1)]), { valueFraction: 2 })).toThrow("valueFraction"); });
});

describe("participation", () => {
  it("classifies high-volume narrow-range absorption", () => {
    const history = Array.from({ length: 4 }, (_, index) => candle(index, 10, 20, 10));
    const current = { ...candle(4, 14, 16, 20), open: 15, close: 15.2 };
    expect(assessParticipation(context([...history, current]), 4).payload?.state).toBe("ABSORPTION");
  });
});
