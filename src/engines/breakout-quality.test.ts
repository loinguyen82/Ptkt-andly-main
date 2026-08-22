import { describe, expect, it } from "vitest";
import type { AnalysisContext, Candle } from "@/core/types";
import { assessBreakoutQuality } from "./breakout-quality";

const breakoutCandle: Candle = {
  openTime: 0,
  closeTime: 10,
  open: 100,
  high: 111,
  low: 99,
  close: 110,
  volume: 100,
  closed: true,
};
const context: AnalysisContext = {
  symbol: "BTCUSDT",
  timeframe: "1H",
  timeframeRole: "PRIMARY_THESIS",
  candles: [breakoutCandle],
  asOfCloseTime: breakoutCandle.closeTime,
  tickSize: 0.1,
};
const zone = { low: 90, high: 100 };

describe("breakout quality", () => {
  it("caps a strong displacement at MEDIUM when relative volume is unavailable", () => {
    const missing = assessBreakoutQuality(context, zone, 10);
    const zeroBaseline = assessBreakoutQuality(context, zone, 10, 0);
    const nonFiniteBaseline = assessBreakoutQuality(
      context,
      zone,
      10,
      Number.POSITIVE_INFINITY,
    );

    expect(missing.payload?.quality).toBe("MEDIUM");
    expect(zeroBaseline.payload?.quality).toBe("MEDIUM");
    expect(nonFiniteBaseline.payload?.quality).toBe("MEDIUM");
    expect(missing.payload?.relativeVolume).toBeNull();
  });

  it("requires sufficient usable relative volume for HIGH quality", () => {
    const high = assessBreakoutQuality(context, zone, 10, 50);
    const insufficient = assessBreakoutQuality(context, zone, 10, 100);

    expect(high.payload?.relativeVolume).toBe(2);
    expect(high.payload?.quality).toBe("HIGH");
    expect(insufficient.payload?.relativeVolume).toBe(1);
    expect(insufficient.payload?.quality).toBe("MEDIUM");
  });
});
