import { describe, expect, it } from "vitest";
import { findPivotTouchCandles, replayPivotLevel } from "./trade-replay";

describe("pivot trade replay", () => {
  it("screens 1m candles only by range intersection without inventing intrabar order", () => {
    const candles = [
      { timeMs: 0, high: 101, low: 100.2 },
      { timeMs: 60_000, high: 100.15, low: 99.7 },
      { timeMs: 120_000, high: 99.5, low: 99.1 },
    ];

    expect(findPivotTouchCandles(candles, 100, 0.1, 1)).toEqual([candles[1]]);
  });

  it("confirms support rejection only when reclaim happens before failure", () => {
    const result = replayPivotLevel([
      { timeMs: 1_000, price: 100.8 },
      { timeMs: 1_100, price: 100.1 },
      { timeMs: 1_200, price: 99.8 },
      { timeMs: 1_300, price: 100.6 },
      { timeMs: 1_400, price: 99.0 },
    ], 100, "support", 0.1, {
      touchToleranceTicks: 1,
      reclaimTicks: 5,
      failureTicks: 10,
    });

    expect(result.outcome).toBe("rejection");
    expect(result.firstTouchTimeMs).toBe(1_100);
    expect(result.timeToReclaimMs).toBe(200);
    expect(result.timeToFailureMs).toBe(300);
    expect(result.maxAdverseTicks).toBeCloseTo(10, 10);
    expect(result.maxReclaimTicks).toBeCloseTo(6, 10);
  });

  it("confirms support break when penetration happens before reclaim", () => {
    const result = replayPivotLevel([
      { timeMs: 1_000, price: 101 },
      { timeMs: 1_100, price: 100.1 },
      { timeMs: 1_200, price: 99.0 },
      { timeMs: 1_300, price: 100.6 },
    ], 100, "support", 0.1, {
      reclaimTicks: 5,
      failureTicks: 8,
    });

    expect(result.outcome).toBe("break");
    expect(result.timeToFailureMs).toBe(100);
    expect(result.timeToReclaimMs).toBe(200);
  });

  it("handles resistance symmetrically", () => {
    const result = replayPivotLevel([
      { timeMs: 1_000, price: 99 },
      { timeMs: 1_100, price: 99.9 },
      { timeMs: 1_200, price: 100.2 },
      { timeMs: 1_300, price: 99.4 },
    ], 100, "resistance", 0.1, {
      reclaimTicks: 5,
      failureTicks: 8,
    });

    expect(result.outcome).toBe("rejection");
    expect(result.maxAdverseTicks).toBeCloseTo(2, 10);
    expect(result.maxReclaimTicks).toBeCloseTo(10, 10);
  });

  it("does not call an already-broken market a fresh support touch", () => {
    const result = replayPivotLevel([
      { timeMs: 1_000, price: 99.5 },
      { timeMs: 1_100, price: 99.0 },
      { timeMs: 1_200, price: 98.5 },
    ], 100, "support", 0.1, {
      reclaimTicks: 5,
      failureTicks: 5,
    });

    expect(result.outcome).toBe("no-touch");
    expect(result.firstTouchTimeMs).toBeNull();
  });

  it("respects the observation horizon instead of using later recovery as fake rejection", () => {
    const result = replayPivotLevel([
      { timeMs: 1_000, price: 101 },
      { timeMs: 1_100, price: 100.1 },
      { timeMs: 1_500, price: 99.8 },
      { timeMs: 4_000, price: 101 },
    ], 100, "support", 0.1, {
      reclaimTicks: 5,
      failureTicks: 5,
      observationMs: 1_000,
    });

    expect(result.outcome).toBe("unresolved");
    expect(result.timeToReclaimMs).toBeNull();
  });

  it("classifies the sampled Binance BTCUSDT DeMark S1 touch as a real break", () => {
    // Binance USD-M aggTrades sampled on 2026-09-01 around the first descent
    // through DeMark S1 = 77950.15. The 1m candle only shows a wick/range;
    // trade ordering proves price kept penetrating before any meaningful reclaim.
    const result = replayPivotLevel([
      { timeMs: 1_788_261_643_482, price: 77953.6 },
      { timeMs: 1_788_261_643_502, price: 77950.2 },
      { timeMs: 1_788_261_643_502, price: 77950.0 },
      { timeMs: 1_788_261_643_503, price: 77948.9 },
      { timeMs: 1_788_261_643_613, price: 77942.1 },
      { timeMs: 1_788_261_645_235, price: 77939.1 },
    ], 77950.15, "support", 0.1, {
      touchToleranceTicks: 1,
      reclaimTicks: 20,
      failureTicks: 20,
    });

    expect(result.outcome).toBe("break");
    expect(result.firstTouchPrice).toBe(77950.2);
    expect(result.timeToFailureMs).toBe(111);
    expect(result.maxAdverseTicks).toBeGreaterThan(100);
    expect(result.timeToReclaimMs).toBeNull();
  });
});
