import { describe, expect, it } from "vitest";
import {
  evaluatePivotReactionTargetFromClosedCandles,
  getDefaultPivotReactionTargetPrice,
} from "./reaction-target";

describe("pivot reaction target", () => {
  it("uses the product's raw-price success thresholds", () => {
    expect(getDefaultPivotReactionTargetPrice("BTCUSDT")).toBe(500);
    expect(getDefaultPivotReactionTargetPrice("btcusdt")).toBe(500);
    expect(getDefaultPivotReactionTargetPrice("XAUUSDT")).toBe(5);
    expect(() => getDefaultPivotReactionTargetPrice("ETHUSDT")).toThrow(/No default pivot reaction target/);
  });

  it("counts one support reaction leg as success", () => {
    const result = evaluatePivotReactionTargetFromClosedCandles([
      { timeMs: 0, high: 110, low: 90 },
      { timeMs: 60_000, high: 104, low: 98 },
      { timeMs: 120_000, high: 105.2, low: 99 },
    ], 100, "support", 30_000, 5);

    expect(result.success).toBe(true);
    expect(result.maxReactionPrice).toBeCloseTo(5.2, 10);
    expect(result.confirmedAtTimeMs).toBe(180_000);
    expect(result.timeToTargetMs).toBe(150_000);
    expect(result.evaluatedCandleCount).toBe(2);
  });

  it("handles resistance symmetrically", () => {
    const result = evaluatePivotReactionTargetFromClosedCandles([
      { timeMs: 0, high: 110, low: 90 },
      { timeMs: 60_000, high: 102, low: 96 },
      { timeMs: 120_000, high: 101, low: 94.8 },
    ], 100, "resistance", 30_000, 5);

    expect(result.success).toBe(true);
    expect(result.targetPrice).toBe(95);
    expect(result.maxReactionPrice).toBeCloseTo(5.2, 10);
    expect(result.maxAdversePrice).toBeCloseTo(2, 10);
  });

  it("never lets the touch candle manufacture a target hit", () => {
    const result = evaluatePivotReactionTargetFromClosedCandles([
      // This candle contains both the touch and a huge apparent move. Its OHLC
      // cannot prove whether that move happened before or after the touch.
      { timeMs: 0, high: 120, low: 95 },
      { timeMs: 60_000, high: 104.9, low: 99 },
      { timeMs: 120_000, high: 104.5, low: 98 },
    ], 100, "support", 45_000, 5);

    expect(result.success).toBe(false);
    expect(result.maxReactionPrice).toBeCloseTo(4.9, 10);
    expect(result.confirmedAtTimeMs).toBeNull();
  });

  it("classifies the real Binance XAUUSDT daily Classic pivot reaction as SUCCESS", () => {
    // Previous completed Binance USD-M daily H/L/C gives Classic P = 4445.09.
    // aggTrades record the first downward touch at 1788225901923. The touch
    // candle is excluded; later closed 1m bars reach 4450.12 (+5.03).
    const result = evaluatePivotReactionTargetFromClosedCandles([
      { timeMs: 1_788_225_900_000, high: 4445.50, low: 4443.09 },
      { timeMs: 1_788_225_960_000, high: 4444.61, low: 4443.26 },
      { timeMs: 1_788_226_020_000, high: 4445.10, low: 4443.81 },
      { timeMs: 1_788_226_080_000, high: 4445.84, low: 4444.89 },
      { timeMs: 1_788_226_140_000, high: 4445.02, low: 4444.00 },
      { timeMs: 1_788_226_200_000, high: 4445.52, low: 4443.68 },
      { timeMs: 1_788_226_260_000, high: 4445.89, low: 4444.47 },
      { timeMs: 1_788_226_320_000, high: 4444.46, low: 4442.02 },
      { timeMs: 1_788_226_380_000, high: 4445.24, low: 4441.51 },
      { timeMs: 1_788_226_440_000, high: 4447.92, low: 4444.12 },
      { timeMs: 1_788_226_500_000, high: 4448.81, low: 4447.01 },
      { timeMs: 1_788_226_560_000, high: 4448.46, low: 4446.72 },
      { timeMs: 1_788_226_620_000, high: 4450.12, low: 4448.23 },
    ], 4445.09, "support", 1_788_225_901_923, getDefaultPivotReactionTargetPrice("XAUUSDT"));

    expect(result.success).toBe(true);
    expect(result.targetPrice).toBeCloseTo(4450.09, 10);
    expect(result.maxReactionPrice).toBeCloseTo(5.03, 10);
    expect(result.confirmedAtTimeMs).toBe(1_788_226_680_000);
    expect(result.timeToTargetMs).toBe(778_077);
    expect(result.evaluatedCandleCount).toBe(12);
  });

  it("classifies the sampled Binance BTCUSDT DeMark S1 window as FAIL for a 500-point reaction", () => {
    // Exact aggTrades touch of DeMark S1 = 77950.15 occurs at 1788261643502.
    // Across the next nine CLOSED 15m candles (135 minutes), the highest high
    // is 78166.70: only +216.55, so this sample cannot pass the 500-point rule.
    const fifteenMinutes = 15 * 60_000;
    const result = evaluatePivotReactionTargetFromClosedCandles([
      { timeMs: 1_788_261_300_000, high: 77988.00, low: 77844.00 },
      { timeMs: 1_788_262_200_000, high: 78166.70, low: 77912.10 },
      { timeMs: 1_788_263_100_000, high: 78162.00, low: 78015.60 },
      { timeMs: 1_788_264_000_000, high: 78123.90, low: 77911.20 },
      { timeMs: 1_788_264_900_000, high: 78071.00, low: 77878.00 },
      { timeMs: 1_788_265_800_000, high: 77955.40, low: 77682.40 },
      { timeMs: 1_788_266_700_000, high: 78044.10, low: 77885.70 },
      { timeMs: 1_788_267_600_000, high: 77979.90, low: 77366.00 },
      { timeMs: 1_788_268_500_000, high: 77870.00, low: 77692.90 },
      { timeMs: 1_788_269_400_000, high: 77995.60, low: 77560.60 },
    ], 77950.15, "support", 1_788_261_643_502, getDefaultPivotReactionTargetPrice("BTCUSDT"), fifteenMinutes);

    expect(result.success).toBe(false);
    expect(result.targetPrice).toBeCloseTo(78450.15, 10);
    expect(result.maxReactionPrice).toBeCloseTo(216.55, 10);
    expect(result.maxAdversePrice).toBeCloseTo(584.15, 10);
    expect(result.confirmedAtTimeMs).toBeNull();
    expect(result.timeToTargetMs).toBeNull();
    expect(result.evaluatedCandleCount).toBe(9);
  });
});
