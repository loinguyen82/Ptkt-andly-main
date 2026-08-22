import { describe, expect, it } from "vitest";
import { dedupeLines } from "./dedupe";
import type { Trendline } from "../types";

function logLine(id: string, slope: number, currentIndex: number): Trendline {
  const priceAtCurrent = 100;
  const intercept = Math.log(priceAtCurrent) - slope * currentIndex;
  return {
    id,
    geometry: {
      id,
      side: "LOWER",
      anchorA: { id: `${id}:a`, index: 0, time: 0, price: Math.exp(intercept), side: "LOWER", segmentId: 0, confirmedAtIndex: 0 },
      anchorB: { id: `${id}:b`, index: 1, time: 1, price: Math.exp(intercept + slope), side: "LOWER", segmentId: 0, confirmedAtIndex: 1 },
      scaleMode: "LOG",
      slope,
      intercept,
    },
    features: {
      hits: 3, points: 1, points2x: 0, pointsHigh: 0, pointsLow: 1, pointsHigh2x: 0, pointsLow2x: 0,
      bounceUp: 1, bounceDown: 0, peaksUp: 0, peaksDown: 0, violations: 0, length: 3, seriesLength: 3,
      priceDev25: 1, priceDev50: 1, priceDev75: 1, rawPriceDev25: 0, rawPriceDev50: 0, rawPriceDev75: 0,
      currentDistance: 0, currentDistanceAtr: 0, tradeEligible: true, touches: [],
    },
    nomination: { lineId: id, ownerFormulaId: "f", ownerTrendSetId: "set", bestPercentile: 1, rawOwnerScore: 1 },
    semanticTrendSetId: "set",
    displayColor: "#fff",
    membership: { inAll: true, inMoreLines: false, inMostRelevant: false },
  };
}

describe("trendline dedupe", () => {
  it("keeps logarithmic lines that meet at the same price but materially diverge per bar", () => {
    const currentIndex = 100;
    const lines = dedupeLines([
      logLine("slow-log", 0.001, currentIndex),
      logLine("fast-log", 0.0011, currentIndex),
    ], currentIndex, 0.01);

    expect(lines.map((line) => line.id)).toEqual(["fast-log", "slow-log"]);
  });
});
