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
  senkouARaw: [undefined, 100, 104],
  senkouBRaw: [undefined, 102, 102],
  chikouSource: [103, 103, 103],
  currentSpanA: [undefined, undefined, 100],
  currentSpanB: [undefined, undefined, 102],
  currentCloudUpper: [undefined, undefined, 102],
  currentCloudLower: [undefined, undefined, 100],
  futureSpanA: [undefined, 100, 104],
  futureSpanB: [undefined, 102, 102],
  senkouAPlot: [undefined, undefined, 100, 104],
  senkouBPlot: [undefined, undefined, 102, 102],
  chikouPlot: [103, 103, undefined],
};

describe("Ichimoku feature coordinates", () => {
  it("detects a Kumo twist on the first projected bar ahead", () => {
    const features = extractIchimokuFeatures(candles, ichimoku, [1, 1, 1], params);

    expect(features.currentCloudPolarity).toBe("BEARISH");
    expect(features.futureCloudPolarity).toBe("BULLISH");
    expect(features.kumoTwistDistanceBars).toBe(1);
  });
});
