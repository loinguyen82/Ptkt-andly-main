import { describe, expect, it } from "vitest";
import { labelOutcome, replayClosedCandles } from "./replay-runner";
import { replayScenarioLifecycle } from "./scenario-replay";
import type { Candle } from "@/core/types";

const candle = (openTime: number, closeTime: number, high: number, low: number, closed = true): Candle => ({ openTime, closeTime, open: 100, high, low, close: 100, volume: 1, closed });

describe("locked replay acceptance criteria", () => {
  it("AC-31: each frame exposes closed history only", () => { const candles = [candle(1, 2, 101, 99), candle(3, 4, 102, 98), candle(5, 6, 103, 97, false)]; const frames = replayClosedCandles(candles); expect(frames).toHaveLength(2); expect(frames[0].candles).toEqual([candles[0]]); expect(frames[1].candles).toEqual([candles[0], candles[1]]); });
  it("AC-32: a candle hitting target and invalidation is honestly ambiguous", () => { const outcome = labelOutcome([candle(1, 2, 110, 90)], 105, 95, true); expect(outcome).toMatchObject({ outcome: "AMBIGUOUS_INTRABAR_ORDER", ambiguousIntrabarOrder: true }); });
  it("AC-31: forming candles cannot decide an outcome", () => { const outcome = labelOutcome([candle(1, 2, 120, 80, false)], 110, 90, true, 100); expect(outcome.outcome).toBe("EXPIRED"); expect(outcome.barsToOutcome).toBeUndefined(); });
  it("AC-31: lifecycle outcomes begin after the confirmation close", () => {
    const cluster = (id: string, price: number) => ({ id, zone: { low: price, high: price }, members: [], independentSourceCount: 1, strengthScore: 1 });
    const candles = [
      { ...candle(1, 2, 120, 99), close: 101 },
      { ...candle(3, 4, 120, 99), close: 101 },
      { ...candle(5, 6, 105, 95), close: 101 },
    ];
    const trace = replayScenarioLifecycle({ symbol: "BTC", timeframe: "1H", direction: "BULLISH", candles, trigger: cluster("trigger", 100), invalidation: cluster("invalid", 90), targetX: cluster("target", 110), structureClear: true });
    expect(trace.points.map((point) => point.state)).toEqual(["FORMING", "CONFIRMED", "CONFIRMED"]);
    expect(trace.outcome?.outcome).toBe("EXPIRED");
  });
  it("AC-31: rejects out-of-order closed candle history", () => expect(() => replayClosedCandles([candle(3, 4, 101, 99), candle(1, 2, 101, 99)])).toThrow("sequence"));
});
