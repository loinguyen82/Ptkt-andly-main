import { describe, expect, it } from "vitest";
import type { Candle, Timeframe } from "./types";
import { IchimokuRuleEngine } from "./engine";
import { timeframeToMs } from "./mtf/timeframe";

function candles(
  count: number,
  symbol = "BTCUSDT",
  timeframe: Timeframe = "1H",
): Candle[] {
  const interval = timeframeToMs(timeframe);
  return Array.from({ length: count }, (_, index) => {
    const open = 100 + index * 0.5;
    return {
      symbol,
      timeframe,
      openTime: index * interval,
      closeTime: (index + 1) * interval - 1,
      open,
      high: open + 1,
      low: open - 0.5,
      close: open + 0.75,
      volume: 10 + index,
      isClosed: true,
    };
  });
}

describe("IchimokuRuleEngine", () => {
  it("uses the evidence-integrity engine version by default", () => {
    const engine = new IchimokuRuleEngine();
    expect(engine.config.version).toBe("1.2.0");
    expect(engine.analyze({ candles: candles(130), generatedAt: 1 }).version).toBe("1.2.0");
  });

  it("produces replay-stable ids and supports an injectable generation time", () => {
    const engine = new IchimokuRuleEngine();
    const input = { candles: candles(130), tickSize: 0.1, generatedAt: 123_456 };
    const first = engine.analyze(input);
    const second = engine.analyze(input);

    expect(first.generatedAt).toBe(123_456);
    expect(second.confluences.map(level => level.id)).toEqual(first.confluences.map(level => level.id));
    expect(second.activeRules.flatMap(rule => rule.evidence.map(item => item.id)))
      .toEqual(first.activeRules.flatMap(rule => rule.evidence.map(item => item.id)));
    expect(second.primaryScenario.id).toBe(first.primaryScenario.id);
  });

  it("isolates scenario ids by market and timeframe while keeping them stable across updates", () => {
    const engine = new IchimokuRuleEngine();
    const first = engine.analyze({ candles: candles(130) });
    const updated = engine.analyze({
      candles: candles(131),
      previousSnapshot: first,
    });
    const otherMarket = engine.analyze({ candles: candles(130, "ETHUSDT") });
    const otherTimeframe = engine.analyze({ candles: candles(130, "BTCUSDT", "4H") });
    const scenarioIds = (snapshot: typeof first) => [
      snapshot.primaryScenario.id,
      snapshot.alternativeScenario.id,
      snapshot.failureScenario.id,
    ];

    expect(scenarioIds(updated)).toEqual(scenarioIds(first));
    expect(scenarioIds(otherMarket)).not.toEqual(scenarioIds(first));
    expect(scenarioIds(otherTimeframe)).not.toEqual(scenarioIds(first));
  });

  it("uses per-analysis tick size without mutating shared engine config", () => {
    const engine = new IchimokuRuleEngine();
    engine.analyze({ candles: candles(130), tickSize: 5 });
    expect(engine.config.reaction.tickSize).toBe(0.01);
    expect(engine.config.target.tickSize).toBe(0.01);
  });

  it("accepts focused nested config overrides and validates them at construction", () => {
    const engine = new IchimokuRuleEngine({
      reaction: { tickSize: 0.1 },
      target: { tickSize: 0.1, maxTargets: 3 },
    });
    expect(engine.config.reaction.tickSize).toBe(0.1);
    expect(engine.config.reaction.confirmationBars).toBe(1);
    expect(engine.config.target.maxTargets).toBe(3);
    expect(() => new IchimokuRuleEngine({ reaction: { confirmationBars: 0 } })).toThrow(/confirmationBars/);
  });

  it("reports current-cloud and Chikou readiness at their real warmup boundaries", () => {
    const engine = new IchimokuRuleEngine();
    const atCurrentCloud = engine.analyze({ candles: candles(78) });
    const atChikouCloud = engine.analyze({ candles: candles(104) });
    expect(atCurrentCloud.dataQuality.ichimokuReady).toBe(true);
    expect(atCurrentCloud.dataQuality.chikouCloudReady).toBe(false);
    expect(atChikouCloud.dataQuality.chikouCloudReady).toBe(true);
  });

  it("rejects invalid runtime market data and invalid instrument metadata", () => {
    const engine = new IchimokuRuleEngine();
    expect(() => engine.analyze({ candles: [{ ...candles(1)[0]!, close: Number.NaN }] })).toThrow(/Invalid OHLC/);
    expect(() => engine.analyze({ candles: candles(1), tickSize: 0 })).toThrow(/tickSize/);
    expect(() => engine.analyze({
      candles: candles(1),
      externalLevels: [{
        id: "bad",
        source: "PIVOT",
        family: "STRUCTURE",
        priceMin: 2,
        priceMax: 1,
        strength: 1,
        timeframe: "1H",
        label: "bad",
      }],
    })).toThrow(/external confluence/);
  });
});
