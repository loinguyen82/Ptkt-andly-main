import { describe, expect, it } from "vitest";
import type { Candle, IchimokuSeries, NumberSeries } from "../types";
import { DEFAULT_ICHIMOKU_PARAMS } from "./core";
import { DEFAULT_REACTION_CONFIG, detectIchimokuReactions } from "./reactions";

function candle(index: number, close: number): Candle {
  return {
    symbol: "BTCUSDT",
    timeframe: "1M",
    openTime: index * 60_000,
    closeTime: (index + 1) * 60_000 - 1,
    open: close - 0.1,
    high: close + 0.4,
    low: close - 0.4,
    close,
    isClosed: true,
  };
}

function series(length: number): IchimokuSeries {
  const empty = (): NumberSeries => new Array(length).fill(undefined);
  return {
    tenkanRaw: new Array(length).fill(100),
    kijunRaw: empty(),
    senkouARaw: empty(),
    senkouBRaw: empty(),
    chikouSource: empty(),
    currentSpanA: empty(),
    currentSpanB: empty(),
    currentCloudUpper: empty(),
    currentCloudLower: empty(),
    futureSpanA: empty(),
    futureSpanB: empty(),
    senkouAPlot: empty(),
    senkouBPlot: empty(),
    chikouPlot: empty(),
  };
}

describe("Ichimoku reactions", () => {
  it("honors the configured number of hold bars before confirming a break", () => {
    const candles = [candle(0, 99), candle(1, 101), candle(2, 100.7), candle(3, 100.6)];
    const ichimoku = series(candles.length);
    const atr = new Array(candles.length).fill(1);

    const twoBar = detectIchimokuReactions(candles, ichimoku, atr, DEFAULT_ICHIMOKU_PARAMS, {
      ...DEFAULT_REACTION_CONFIG,
      confirmationBars: 2,
    });
    const oneBar = detectIchimokuReactions(candles, ichimoku, atr, DEFAULT_ICHIMOKU_PARAMS, {
      ...DEFAULT_REACTION_CONFIG,
      confirmationBars: 1,
    });

    expect(twoBar).toEqual(expect.arrayContaining([
      expect.objectContaining({ component: "TENKAN", event: "BREAK_CONFIRMED", direction: "BULLISH" }),
    ]));
    expect(oneBar.some(event => event.event === "BREAK_CONFIRMED")).toBe(false);
  });

  it("creates stable event ids across identical calculations", () => {
    const candles = [candle(0, 99), candle(1, 101), candle(2, 100.7)];
    const ichimoku = series(candles.length);
    const atr = new Array(candles.length).fill(1);
    const first = detectIchimokuReactions(candles, ichimoku, atr, DEFAULT_ICHIMOKU_PARAMS, DEFAULT_REACTION_CONFIG);
    const second = detectIchimokuReactions(candles, ichimoku, atr, DEFAULT_ICHIMOKU_PARAMS, DEFAULT_REACTION_CONFIG);
    expect(second.map(event => event.id)).toEqual(first.map(event => event.id));
  });

  it("applies the same confirmation window to Kumo breakouts", () => {
    const candles = [candle(0, 99), candle(1, 101), candle(2, 100.7), candle(3, 100.6)];
    const ichimoku = series(candles.length);
    ichimoku.currentCloudUpper.fill(100);
    ichimoku.currentCloudLower.fill(99.5);
    const events = detectIchimokuReactions(
      candles,
      ichimoku,
      new Array(candles.length).fill(1),
      DEFAULT_ICHIMOKU_PARAMS,
      { ...DEFAULT_REACTION_CONFIG, confirmationBars: 2 },
    );
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ component: "KUMO_UPPER", event: "BREAK_CONFIRMED", direction: "BULLISH" }),
    ]));
  });

  it("rejects an unusable confirmation period", () => {
    expect(() => detectIchimokuReactions([], series(0), [], DEFAULT_ICHIMOKU_PARAMS, { ...DEFAULT_REACTION_CONFIG, confirmationBars: 0 }))
      .toThrow(/confirmationBars/);
  });
});
