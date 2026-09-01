import { describe, expect, it } from "vitest";
import {
  evaluatePivotReactionTargetFromClosedCandles,
  getDefaultPivotReactionTargetPrice,
} from "./reaction-target";

const ONE_MINUTE = 60_000;
const FIFTEEN_MINUTES = 15 * ONE_MINUTE;

describe("real Binance pivot reaction fixtures — 2026-09-01", () => {
  it("classifies BTCUSDT Fibonacci R1 as PASS for the 500-point rule", () => {
    // Previous completed daily: H=79228.50 L=77350.70 C=78549.60.
    // aggTrades first print >= Fib R1 is 79093.60 at 1788241127118.
    const previousHigh = 79_228.5;
    const previousLow = 77_350.7;
    const previousClose = 78_549.6;
    const pivot = (previousHigh + previousLow + previousClose) / 3;
    const level = pivot + (previousHigh - previousLow) * 0.382;

    const result = evaluatePivotReactionTargetFromClosedCandles([
      { timeMs: 1_788_241_500_000, high: 79_196.0, low: 79_050.0 },
      { timeMs: 1_788_242_400_000, high: 79_149.8, low: 78_922.6 },
      { timeMs: 1_788_243_300_000, high: 79_000.0, low: 78_784.3 },
      { timeMs: 1_788_244_200_000, high: 78_912.4, low: 78_826.5 },
      { timeMs: 1_788_245_100_000, high: 78_850.0, low: 78_705.8 },
      { timeMs: 1_788_246_000_000, high: 78_774.5, low: 78_673.5 },
      { timeMs: 1_788_246_900_000, high: 78_758.4, low: 78_666.8 },
      { timeMs: 1_788_247_800_000, high: 78_758.4, low: 78_467.6 },
    ], level, "resistance", 1_788_241_127_118, getDefaultPivotReactionTargetPrice("BTCUSDT"), FIFTEEN_MINUTES);

    expect(result.success).toBe(true);
    expect(result.targetPrice).toBeCloseTo(level - 500, 8);
    expect(result.maxReactionPrice).toBeGreaterThanOrEqual(500);
    expect(result.confirmedAtTimeMs).toBe(1_788_248_700_000);
  });

  it("classifies the shared XAUUSDT Classic S2 / Fibonacci S3 physical rail as PASS", () => {
    // Classic S2 and Fibonacci S3 are exactly the same physical rail: 4369.78.
    // aggTrades cross it at 1788265954588 in the 4369.80 -> 4369.77 burst.
    // The touch minute is excluded; later 1m high 4375.77 gives +5.99.
    const level = 4_369.78;
    const result = evaluatePivotReactionTargetFromClosedCandles([
      { timeMs: 1_788_265_920_000, high: 4_373.18, low: 4_366.13 },
      { timeMs: 1_788_265_980_000, high: 4_369.44, low: 4_368.19 },
      { timeMs: 1_788_266_040_000, high: 4_369.66, low: 4_364.59 },
      { timeMs: 1_788_266_100_000, high: 4_365.15, low: 4_361.85 },
      { timeMs: 1_788_266_160_000, high: 4_363.87, low: 4_359.47 },
      { timeMs: 1_788_266_220_000, high: 4_359.64, low: 4_358.00 },
      { timeMs: 1_788_266_280_000, high: 4_363.25, low: 4_358.00 },
      { timeMs: 1_788_266_340_000, high: 4_367.65, low: 4_361.26 },
      { timeMs: 1_788_266_400_000, high: 4_364.37, low: 4_362.72 },
      { timeMs: 1_788_266_460_000, high: 4_364.89, low: 4_362.94 },
      { timeMs: 1_788_266_520_000, high: 4_364.87, low: 4_362.09 },
      { timeMs: 1_788_266_580_000, high: 4_366.93, low: 4_363.36 },
      { timeMs: 1_788_266_640_000, high: 4_371.58, low: 4_366.28 },
      { timeMs: 1_788_266_700_000, high: 4_373.66, low: 4_370.64 },
      { timeMs: 1_788_266_760_000, high: 4_373.95, low: 4_371.47 },
      { timeMs: 1_788_266_820_000, high: 4_375.77, low: 4_372.20 },
    ], level, "support", 1_788_265_954_588, getDefaultPivotReactionTargetPrice("XAUUSDT"), ONE_MINUTE);

    expect(result.success).toBe(true);
    expect(result.maxReactionPrice).toBeCloseTo(5.99, 8);
    expect(result.confirmedAtTimeMs).toBe(1_788_266_880_000);
  });

  it("classifies XAUUSDT DeMark S1 as FAIL for the 5-point rule", () => {
    // DeMark S1 = 4391.575. aggTrades move from 4391.59 to 4391.51 at
    // 1788251224671, proving a downward crossing. The touch minute is ignored.
    // Subsequent closed 1m bars never reach 4396.575 before the selloff extends.
    const level = 4_391.575;
    const result = evaluatePivotReactionTargetFromClosedCandles([
      { timeMs: 1_788_251_220_000, high: 4_393.73, low: 4_391.51 },
      { timeMs: 1_788_251_280_000, high: 4_393.04, low: 4_388.00 },
      { timeMs: 1_788_251_340_000, high: 4_389.98, low: 4_388.10 },
      { timeMs: 1_788_251_400_000, high: 4_389.62, low: 4_382.60 },
      { timeMs: 1_788_251_460_000, high: 4_386.07, low: 4_382.21 },
      { timeMs: 1_788_251_520_000, high: 4_384.06, low: 4_380.02 },
      { timeMs: 1_788_251_580_000, high: 4_384.00, low: 4_379.30 },
      { timeMs: 1_788_251_640_000, high: 4_381.60, low: 4_379.35 },
      { timeMs: 1_788_251_700_000, high: 4_382.99, low: 4_380.08 },
      { timeMs: 1_788_251_760_000, high: 4_383.50, low: 4_380.00 },
      { timeMs: 1_788_251_820_000, high: 4_381.03, low: 4_377.20 },
      { timeMs: 1_788_251_880_000, high: 4_382.20, low: 4_376.32 },
      { timeMs: 1_788_251_940_000, high: 4_383.23, low: 4_377.58 },
      { timeMs: 1_788_252_000_000, high: 4_386.91, low: 4_380.25 },
    ], level, "support", 1_788_251_224_671, getDefaultPivotReactionTargetPrice("XAUUSDT"), ONE_MINUTE);

    expect(result.success).toBe(false);
    expect(result.maxReactionPrice).toBeLessThan(5);
    expect(result.confirmedAtTimeMs).toBeNull();
  });
});
