import { describe, expect, it } from "vitest";
import { evaluateLine } from "./interactions";
import { SPIDERTREND_CANONICAL_V2 } from "./profile";
import type { Candle, TrendlineEngineProfile } from "./types";

const candles: Candle[] = [
  { time: 0, open: 10.2, high: 20, low: 9.8, close: 10.5 },
  { time: 1, open: 10.8, high: 40, low: 10, close: 11 },
  { time: 2, open: 10.4, high: 20, low: 9.9, close: 10.5 },
];

const line = {
  id: "documented-peak-down",
  side: "SUPPORT" as const,
  anchorA: { index: 0, time: 0, price: 10, side: "SUPPORT" as const, isPointN: true, isPoint2N: false },
  anchorB: { index: 2, time: 2, price: 10, side: "SUPPORT" as const, isPointN: true, isPoint2N: false },
  slopePerBar: 0,
  intercept: 10,
  sourcePairs: [[0, 2]] as Array<[number, number]>,
};

const flags = {
  highN: [false, false, false],
  lowN: [false, true, false],
  high2N: [false, false, false],
  low2N: [false, false, false],
};

describe("TrendSpider documented peaksDown prominence", () => {
  it("uses HIGH-vs-HIGH prominence for a LOW-touch bounceDown", () => {
    const documentedProfile: TrendlineEngineProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      peaks: {
        ...SPIDERTREND_CANONICAL_V2.peaks,
        atrFactor: 0.5,
        adjacentProminence: "MIN_BOTH",
        peakDownSource: "HIGH_VS_HIGH",
      },
    };

    const documented = evaluateLine(
      candles,
      line,
      flags,
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "peak-down-docs" },
      documentedProfile,
    );

    expect(documented.context.bounceDown).toBe(1);
    expect(documented.context.peaksDown).toBe(1);

    const intuitiveLowProfile: TrendlineEngineProfile = {
      ...documentedProfile,
      peaks: { ...documentedProfile.peaks, peakDownSource: "LOW_VS_LOW" },
    };
    const intuitiveLow = evaluateLine(
      candles,
      line,
      flags,
      { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "peak-down-low" },
      intuitiveLowProfile,
    );

    expect(intuitiveLow.context.bounceDown).toBe(1);
    expect(intuitiveLow.context.peaksDown).toBe(0);
  });

  it("keeps the canonical profile aligned with the current Formula Reference", () => {
    expect(SPIDERTREND_CANONICAL_V2.peaks.peakDownSource).toBe("HIGH_VS_HIGH");
  });
});
