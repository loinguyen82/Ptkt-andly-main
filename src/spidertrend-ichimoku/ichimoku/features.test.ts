import { describe, expect, it } from "vitest";
import { extractIchimokuFeatures } from "./features";
import type { Candle, IchimokuParams, IchimokuSeries } from "../types";

const params: IchimokuParams = {
  tenkanLength: 1,
  kijunLength: 1,
  displacement: 1,
  senkouBLength: 1,
};

const candles: Candle[] = [0, 1, 2].map((index) => ({
  symbol: "BTCUSDT",
  timeframe: "1H",
  openTime: index * 3_600_000,
  closeTime: (index + 1) * 3_600_000 - 1,
  open: 102,
  high: 104,
  low: 101,
  close: 103,
  volume: 10,
  isClosed: true,
}));

const ichimoku: IchimokuSeries = {
  tenkanRaw: [102, 102, 102],
  kijunRaw: [102, 102, 102],
  senkouARaw: [100, 101, 106],
  senkouBRaw: [104, 103, 102],
  chikouSource: [103, 103, 103],
  currentSpanA: [undefined, 100, 101],
  currentSpanB: [undefined, 104, 103],
  currentCloudUpper: [undefined, 104, 103],
  currentCloudLower: [undefined, 100, 101],
  futureSpanA: [100, 101, 106],
  futureSpanB: [104, 103, 102],
  senkouAPlot: [undefined, 100, 101, 106],
  senkouBPlot: [undefined, 104, 103, 102],
  chikouPlot: [103, 103, undefined],
};

describe("Ichimoku feature coordinates", () => {
  it("detects a Kumo twist on the first projected bar ahead", () => {
    const features = extractIchimokuFeatures(candles, ichimoku, [1, 1, 1], params);

    expect(features.currentCloudPolarity).toBe("BEARISH");
    expect(features.futureCloudPolarity).toBe("BULLISH");
    expect(features.kumoTwistDistanceBars).toBe(1);
  });

  it("measures Future Kumo expansion from projected Senkou values rather than the visible current cloud", () => {
    const features = extractIchimokuFeatures(candles, ichimoku, [1, 1, 1], params);

    // The visible cloud shrinks from 4 to 2, while the projected cloud expands
    // from 2 to 4. Future Kumo strength must follow the projected coordinate.
    expect(features.cloudThickness).toBe(2);
    expect(features.cloudExpansionRate).toBe(2);
  });
});
