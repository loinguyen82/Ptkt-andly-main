import { describe, expect, it } from "vitest";
import { toRenderable, trendlinePresentationCursor } from "./renderer";
import type { Trendline } from "./types";

const line: Trendline = {
  id: "support-live-extension",
  geometry: {
    id: "support-live-extension",
    side: "LOWER",
    anchorA: { id: "a", index: 0, time: 1_000, price: 100, side: "LOWER", segmentId: 0, confirmedAtIndex: 1 },
    anchorB: { id: "b", index: 1, time: 2_000, price: 102, side: "LOWER", segmentId: 0, confirmedAtIndex: 2 },
    scaleMode: "LINEAR",
    slope: 2,
    intercept: 100,
  },
  features: {
    hits: 2, points: 2, points2x: 0, pointsHigh: 0, pointsLow: 2,
    pointsHigh2x: 0, pointsLow2x: 0, bounceUp: 1, bounceDown: 0,
    peaksUp: 0, peaksDown: 0, violations: 0, length: 2, seriesLength: 2,
    priceDev25: 0, priceDev50: 0, priceDev75: 0,
    rawPriceDev25: 0, rawPriceDev50: 0, rawPriceDev75: 0,
    currentDistance: 1, currentDistanceAtr: 0.1, tradeEligible: true, touches: [],
  },
  nomination: { lineId: "support-live-extension", ownerFormulaId: "f", ownerTrendSetId: "s", bestPercentile: 1, rawOwnerScore: 1 },
  semanticTrendSetId: "s",
  displayColor: "#22c55e",
  membership: { inAll: true, inMoreLines: true, inMostRelevant: true },
};

describe("trendline live presentation", () => {
  it("moves the render cursor one index and one timestamp onto a newer running candle", () => {
    expect(trendlinePresentationCursor(2, 2_000, 3_000)).toEqual({
      currentIndex: 2,
      currentTime: 3_000,
      includesRunningCandle: true,
    });
    expect(trendlinePresentationCursor(2, 2_000, undefined)).toEqual({
      currentIndex: 1,
      currentTime: 2_000,
      includesRunningCandle: false,
    });
  });

  it("extends only render output without mutating engine geometry", () => {
    const geometryBefore = structuredClone(line.geometry);
    const [rendered] = toRenderable([line], 2, 3_000, "MOST_RELEVANT", 104);

    expect(rendered).toMatchObject({ endTime: 3_000, endPrice: 104 });
    expect(line.geometry).toEqual(geometryBefore);
  });

  it("evaluates near-touch at the rendered live endpoint rather than the stale closed-bar distance", () => {
    const [nearLive] = toRenderable([line], 2, 3_000, "MOST_RELEVANT", 104, 0.15);
    const [farLive] = toRenderable([line], 2, 3_000, "MOST_RELEVANT", 100, 0.15);

    expect(nearLive.nearTouch).toBe(true);
    expect(farLive.nearTouch).toBe(false);
  });

  it("keeps an exact live endpoint visible when the snapshot has no usable ATR yet", () => {
    const withoutAtr = {
      ...line,
      features: { ...line.features, currentDistance: 0, currentDistanceAtr: 0 },
    };
    const [rendered] = toRenderable([withoutAtr], 2, 3_000, "MOST_RELEVANT", 104, 0.15);

    expect(rendered.nearTouch).toBe(true);
  });
});
