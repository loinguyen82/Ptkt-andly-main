import { describe, expect, it } from "vitest";
import { analyzeIchimoku } from "./engine";

function candles(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    time: index * 60_000,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    isClosed: true,
  }));
}

describe("legacy Ichimoku compatibility engine", () => {
  it("fails clearly when no confirmed candle is available", () => {
    expect(() => analyzeIchimoku({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles: [{ ...candles(1)[0]!, isClosed: false }],
    })).toThrow(/closed candle/);
  });

  it("does not treat a candle with missing closure provenance as confirmed", () => {
    expect(() => analyzeIchimoku({
      symbol: "BTCUSDT",
      timeframe: "1H",
      candles: [{ ...candles(1)[0]!, isClosed: undefined }],
    })).toThrow(/closed candle/);
  });

  it("does not invent directional targets or invalidations during warmup neutrality", () => {
    const snapshot = analyzeIchimoku({ symbol: "BTCUSDT", timeframe: "1H", candles: candles(10) });
    expect(snapshot.bias).toBe("NEUTRAL");
    expect(snapshot.targets).toEqual([]);
    expect(snapshot.invalidations).toEqual([]);
  });

  it("uses displaced-cloud warmup boundaries", () => {
    const currentCloud = analyzeIchimoku({ symbol: "BTCUSDT", timeframe: "1H", candles: candles(78) });
    const chikouCloud = analyzeIchimoku({ symbol: "BTCUSDT", timeframe: "1H", candles: candles(104) });
    expect(currentCloud.dataQuality.ichimokuReady).toBe(true);
    expect(currentCloud.dataQuality.chikouCloudReady).toBe(false);
    expect(chikouCloud.dataQuality.chikouCloudReady).toBe(true);
  });
});
