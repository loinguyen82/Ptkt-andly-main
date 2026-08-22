import { describe, expect, it } from "vitest";
import type { Trendline, TrendlineSide } from "@/spidertrend-auto-trendline";
import { selectTrendlineTradeEntries } from "./trendlineTradeEntries";

function line(id: string, side: TrendlineSide, price: number): Trendline {
  return {
    id,
    geometry: {
      id: `${id}:geometry`, side,
      anchorA: { id: `${id}:a`, index: 0, time: 0, price, side, segmentId: 0, confirmedAtIndex: 0 },
      anchorB: { id: `${id}:b`, index: 1, time: 1, price, side, segmentId: 0, confirmedAtIndex: 1 },
      scaleMode: "LINEAR", slope: 0, intercept: price,
    },
    features: {
      hits: 3, points: 0, points2x: 0, pointsHigh: 0, pointsLow: 0, pointsHigh2x: 0, pointsLow2x: 0,
      bounceUp: 0, bounceDown: 0, peaksUp: 0, peaksDown: 0, violations: 0, length: 3, seriesLength: 3,
      priceDev25: 0, priceDev50: 0, priceDev75: 0, rawPriceDev25: 0, rawPriceDev50: 0, rawPriceDev75: 0,
      currentDistance: 0, currentDistanceAtr: 0, tradeEligible: true, touches: [],
    },
    nomination: { lineId: id, ownerFormulaId: "test", ownerTrendSetId: "test", bestPercentile: 1, rawOwnerScore: 80 },
    semanticTrendSetId: "test", displayColor: "#fff",
    score: { totalScore: 80, rejectionScore: 80, touchScore: 80, violationScore: 100, confluenceScore: 0, proximityScore: 100, reasons: [] },
    membership: { inAll: true, inMoreLines: true, inMostRelevant: true },
  };
}

describe("selectTrendlineTradeEntries", () => {
  it("only publishes a buy below price and a sell above price", () => {
    const entries = selectTrendlineTradeEntries([
      line("support", "LOWER", 95),
      line("resistance", "UPPER", 105),
      line("broken-support", "LOWER", 105),
      line("broken-resistance", "UPPER", 95),
    ], 10, 100, 60);

    expect(entries).toEqual([
      { price: 95, type: "LONG", score: 80 },
      { price: 105, type: "SHORT", score: 80 },
    ]);
  });

  it("does not label entries without a valid current price", () => {
    expect(selectTrendlineTradeEntries([line("support", "LOWER", 95)], 10, undefined, 60)).toEqual([]);
  });
});
