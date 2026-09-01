import { describe, expect, it } from "vitest";
import { replayPivotLevel } from "./trade-replay";

const XAU_TICK_SIZE = 0.01;
const FIVE_PRICE_UNITS_IN_TICKS = 500;

const thresholds = {
  touchToleranceTicks: 0,
  reclaimTicks: FIVE_PRICE_UNITS_IN_TICKS,
  failureTicks: FIVE_PRICE_UNITS_IN_TICKS,
} as const;

describe("real Binance XAUUSDT pivot event-order fixtures — 2026-09-01", () => {
  it("classifies Fibonacci S1 as rejection because +5 reclaim happens before -5 failure", () => {
    const level = 4_416.32158;

    // Exact Binance USD-M aggTrades around the first touch and first +5 reclaim.
    // The touch sequence is 4416.40 -> 4416.31 at 1788249850220.
    // 4421.32 is still 0.00158 below the +5 target; 4421.34 is the first
    // threshold-qualified reclaim at 1788249934528.
    // Binance 1m candles covering the interval have lows 4416.12 and 4416.54,
    // both far above the -5 failure price 4411.32158, so failure cannot precede it.
    const result = replayPivotLevel([
      { timeMs: 1_788_249_850_219, price: 4_416.40 },
      { timeMs: 1_788_249_850_220, price: 4_416.31 },
      { timeMs: 1_788_249_850_726, price: 4_416.22 },
      { timeMs: 1_788_249_934_527, price: 4_421.32 },
      { timeMs: 1_788_249_934_528, price: 4_421.34 },
    ], level, "support", XAU_TICK_SIZE, thresholds);

    expect(result.outcome).toBe("rejection");
    expect(result.firstTouchTimeMs).toBe(1_788_249_850_220);
    expect(result.firstTouchPrice).toBe(4_416.31);
    expect(result.timeToReclaimMs).toBe(84_308);
    expect(result.timeToFailureMs).toBeNull();
    expect(result.maxReclaimTicks).toBeGreaterThanOrEqual(FIVE_PRICE_UNITS_IN_TICKS);
    expect(result.maxAdverseTicks).toBeLessThan(FIVE_PRICE_UNITS_IN_TICKS);
  });

  it("classifies Classic S1 as break because -5 failure happens before +5 reclaim", () => {
    const level = 4_413.37;

    // Exact Binance USD-M first touch is 4413.37 at 1788250000097 after
    // trading 4413.40. The first -5 print is 4408.37 at 1788250181892.
    // From the touch through that failure, the containing/subsequent Binance
    // 1m candle highs stay below the +5 reclaim price 4418.37, so reclaim
    // cannot have occurred first.
    const result = replayPivotLevel([
      { timeMs: 1_788_250_000_097, price: 4_413.40 },
      { timeMs: 1_788_250_000_097, price: 4_413.37 },
      { timeMs: 1_788_250_160_361, price: 4_411.77 },
      { timeMs: 1_788_250_181_885, price: 4_408.65 },
      { timeMs: 1_788_250_181_892, price: 4_408.39 },
      { timeMs: 1_788_250_181_892, price: 4_408.37 },
    ], level, "support", XAU_TICK_SIZE, thresholds);

    expect(result.outcome).toBe("break");
    expect(result.firstTouchTimeMs).toBe(1_788_250_000_097);
    expect(result.firstTouchPrice).toBe(4_413.37);
    expect(result.timeToFailureMs).toBe(181_795);
    expect(result.timeToReclaimMs).toBeNull();
    expect(result.maxAdverseTicks).toBeGreaterThanOrEqual(FIVE_PRICE_UNITS_IN_TICKS);
    expect(result.maxReclaimTicks).toBeLessThan(FIVE_PRICE_UNITS_IN_TICKS);
  });
});
