import { describe, expect, it } from "vitest";
import { ScenarioEngineV2 } from "@/integration/scenario-engine-v2";
import { labelOutcome } from "@/replay/replay-runner";

describe("stateful scenarios and replay", () => {
  const cluster = (id: string, price: number) => ({ id, zone: { low: price, high: price }, members: [], independentSourceCount: 1, strengthScore: 0.5 });
  const closedCandle = (closeTime: number, open: number, high: number, low: number, close: number) => ({ closeTime, open, high, low, close, closed: true as const });
  it("re-evaluates the same closed candle when structure data becomes available", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), close: 99, asOfCloseTime: 1 };
    expect(engine.update({ ...input, structureClear: false }).state).toBe("NO_TRADE");
    const ready = engine.update({ ...input, structureClear: true });
    expect(ready.state).toBe("WATCH");
    expect(ready.triggerHoldCount).toBe(0);
    expect(engine.update({ ...input, structureClear: true })).toBe(ready);
  });
  it("does not count the same trigger candle twice when inputs are enriched", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), close: 101, asOfCloseTime: 1, structureClear: true };
    expect(engine.update(input).triggerHoldCount).toBe(1);
    expect(engine.update({ ...input, targetY: cluster("y", 120) }).triggerHoldCount).toBe(1);
  });
  it("requires two closes before confirmation", () => { const engine = new ScenarioEngineV2(); const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), structureClear: true }; expect(engine.update({ ...input, close: 101, asOfCloseTime: 1 }).state).toBe("FORMING"); expect(engine.update({ ...input, close: 101, asOfCloseTime: 2 }).state).toBe("CONFIRMED"); });
  it("does not confirm until an actionable target exists", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), structureClear: true, close: 101 };
    expect(engine.update({ ...input, asOfCloseTime: 1 }).state).toBe("NO_TRADE");
    expect(engine.update({ ...input, asOfCloseTime: 2 }).state).toBe("NO_TRADE");
    expect(engine.update({ ...input, targetX: cluster("x", 110), asOfCloseTime: 2 }).state).toBe("FORMING");
    expect(engine.update({ ...input, targetX: cluster("x", 110), asOfCloseTime: 3 }).state).toBe("CONFIRMED");
  });
  it("is idempotent for duplicate or out-of-order closed candles", () => { const engine = new ScenarioEngineV2(); const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), structureClear: true, close: 101 }; expect(engine.update({ ...input, asOfCloseTime: 2 }).state).toBe("FORMING"); expect(engine.update({ ...input, asOfCloseTime: 2 }).state).toBe("FORMING"); expect(engine.update({ ...input, asOfCloseTime: 1 }).state).toBe("FORMING"); expect(engine.update({ ...input, asOfCloseTime: 3 }).state).toBe("CONFIRMED"); });
  it("keeps invalidation terminal and explains weakening", () => { const engine = new ScenarioEngineV2(); const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), structureClear: true }; engine.update({ ...input, close: 101, asOfCloseTime: 1 }); engine.update({ ...input, close: 101, asOfCloseTime: 2 }); expect(engine.update({ ...input, close: 99, asOfCloseTime: 3 })).toMatchObject({ state: "WEAKENING", weakeningReason: expect.any(String) }); expect(engine.update({ ...input, close: 89, asOfCloseTime: 4 }).state).toBe("INVALIDATED"); expect(engine.update({ ...input, close: 101, asOfCloseTime: 5 }).state).toBe("INVALIDATED"); });
  it("refuses inverted scenario geometry", () => { const engine = new ScenarioEngineV2(); expect(engine.update({ symbol: "BTC", timeframe: "1H", direction: "BULLISH", trigger: cluster("t", 100), invalidation: cluster("i", 110), targetX: cluster("x", 120), structureClear: true, close: 101, asOfCloseTime: 1 }).state).toBe("NO_TRADE"); });
  it("does not invent intrabar ordering", () => { const result = labelOutcome([{ openTime: 1, closeTime: 2, open: 100, high: 112, low: 88, close: 100, volume: 1, closed: true }], 110, 90, true); expect(result.outcome).toBe("AMBIGUOUS_INTRABAR_ORDER"); });

  it("does not mark targets reached before confirmation and tracks the ordered target chain afterwards", () => {
    const engine = new ScenarioEngineV2();
    const input = {
      symbol: "BTC",
      timeframe: "1H",
      direction: "BULLISH" as const,
      trigger: cluster("t", 100),
      invalidation: cluster("i", 90),
      targetX: cluster("x", 110),
      targetY: cluster("y", 120),
      targetZ: cluster("z", 130),
      structureClear: true,
      lifecycleId: "first",
    };

    expect(engine.update({ ...input, close: 135, asOfCloseTime: 1 }).reachedTargets).toEqual([]);
    expect(engine.update({ ...input, close: 101, asOfCloseTime: 2 })).toMatchObject({ state: "CONFIRMED", reachedTargets: [] });
    expect(engine.update({ ...input, close: 125, asOfCloseTime: 3 }).reachedTargets).toEqual(["x", "y"]);
    expect(engine.update({ ...input, close: 131, asOfCloseTime: 4 }).reachedTargets).toEqual(["x", "y", "z"]);
  });

  it("counts a bullish target traded through by a later closed candle even when it closes back below", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), structureClear: true };
    engine.update({ ...input, close: 101, asOfCloseTime: 1, latestClosedCandle: closedCandle(1, 99, 102, 99, 101) });
    expect(engine.update({ ...input, close: 101.5, asOfCloseTime: 2, latestClosedCandle: closedCandle(2, 100.5, 102, 100, 101.5) })).toMatchObject({ state: "CONFIRMED", reachedTargets: [] });

    const touched = engine.update({ ...input, close: 106, asOfCloseTime: 3, latestClosedCandle: closedCandle(3, 101.5, 111, 101, 106) });
    expect(touched.reachedTargets).toEqual(["x"]);
  });

  it("counts a bearish target traded through by a later closed candle even when it closes back above", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BEARISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 110), targetX: cluster("x", 90), structureClear: true };
    engine.update({ ...input, close: 99, asOfCloseTime: 1, latestClosedCandle: closedCandle(1, 101, 101.2, 98.8, 99) });
    expect(engine.update({ ...input, close: 98.5, asOfCloseTime: 2, latestClosedCandle: closedCandle(2, 99.5, 100, 98, 98.5) })).toMatchObject({ state: "CONFIRMED", reachedTargets: [] });

    const touched = engine.update({ ...input, close: 94, asOfCloseTime: 3, latestClosedCandle: closedCandle(3, 98.5, 99, 89, 94) });
    expect(touched.reachedTargets).toEqual(["x"]);
  });

  it("re-arms identical geometry under a new lifecycle after terminal invalidation", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), structureClear: true };
    const invalidated = engine.update({ ...input, lifecycleId: "first", close: 89, asOfCloseTime: 1 });
    const rearmed = engine.update({ ...input, lifecycleId: "second", close: 101, asOfCloseTime: 2 });

    expect(invalidated.state).toBe("INVALIDATED");
    expect(rearmed.state).toBe("FORMING");
    expect(rearmed.id).not.toBe(invalidated.id);
  });

  it("bounds retained scenario history", () => {
    const engine = new ScenarioEngineV2(2);
    const input = { timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), structureClear: true, close: 101 };
    engine.update({ ...input, symbol: "A", asOfCloseTime: 10 });
    engine.update({ ...input, symbol: "B", asOfCloseTime: 10 });
    engine.update({ ...input, symbol: "C", asOfCloseTime: 10 });

    expect(engine.update({ ...input, symbol: "A", asOfCloseTime: 9 }).createdAtCloseTime).toBe(9);
  });

  it("confirms a bullish reaction only after a later closed-candle retest", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BULLISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 90), targetX: cluster("x", 110), structureClear: true };

    expect(engine.update({ ...input, close: 101, asOfCloseTime: 1, latestClosedCandle: closedCandle(1, 99, 102, 99, 101) }).state).toBe("FORMING");
    const breakout = engine.update({ ...input, close: 101.5, asOfCloseTime: 2, latestClosedCandle: closedCandle(2, 100.5, 102, 100, 101.5) });
    expect(breakout).toMatchObject({ state: "CONFIRMED", confirmedAt: 2 });
    expect(breakout.retestTouchedAt).toBeUndefined();
    expect(breakout.reactionConfirmedAt).toBeUndefined();

    const retest = engine.update({ ...input, close: 99.5, asOfCloseTime: 3, latestClosedCandle: closedCandle(3, 101, 101.2, 99.2, 99.5) });
    expect(retest).toMatchObject({ state: "RETESTING", retestTouchedAt: 3 });
    expect(retest.reactionConfirmedAt).toBeUndefined();

    expect(engine.update({ ...input, close: 101.2, asOfCloseTime: 4, latestClosedCandle: closedCandle(4, 99.9, 101.4, 99.8, 101.2) }))
      .toMatchObject({ state: "REACTION_CONFIRMED", retestTouchedAt: 3, reactionConfirmedAt: 4 });
  });

  it("confirms a bearish reaction only after a later closed-candle retest", () => {
    const engine = new ScenarioEngineV2();
    const input = { symbol: "BTC", timeframe: "1H", direction: "BEARISH" as const, trigger: cluster("t", 100), invalidation: cluster("i", 110), targetX: cluster("x", 90), structureClear: true };

    expect(engine.update({ ...input, close: 99, asOfCloseTime: 1, latestClosedCandle: closedCandle(1, 101, 101.2, 98.8, 99) }).state).toBe("FORMING");
    const breakout = engine.update({ ...input, close: 98.8, asOfCloseTime: 2, latestClosedCandle: closedCandle(2, 99.5, 100.2, 98, 98.8) });
    expect(breakout).toMatchObject({ state: "CONFIRMED", confirmedAt: 2 });
    expect(breakout.retestTouchedAt).toBeUndefined();
    expect(breakout.reactionConfirmedAt).toBeUndefined();

    const retest = engine.update({ ...input, close: 100.5, asOfCloseTime: 3, latestClosedCandle: closedCandle(3, 99, 100.8, 98.8, 100.5) });
    expect(retest).toMatchObject({ state: "RETESTING", retestTouchedAt: 3 });
    expect(retest.reactionConfirmedAt).toBeUndefined();

    expect(engine.update({ ...input, close: 98.8, asOfCloseTime: 4, latestClosedCandle: closedCandle(4, 100.1, 100.2, 98.5, 98.8) }))
      .toMatchObject({ state: "REACTION_CONFIRMED", retestTouchedAt: 3, reactionConfirmedAt: 4 });
  });
});
