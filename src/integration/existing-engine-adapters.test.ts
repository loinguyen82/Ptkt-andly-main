import { describe, expect, it } from "vitest";
import { adaptTrendline } from "./existing-engine-adapters";
import type { EngineOutput, Trendline } from "@/spidertrend-auto-trendline";

function line(id: string, tradeEligible: boolean): Trendline {
  return {
    id,
    geometry: {
      id,
      side: "LOWER",
      anchorA: { id: `${id}:a`, index: 0, time: 0, price: 100, side: "LOWER", segmentId: 0, confirmedAtIndex: 0 },
      anchorB: { id: `${id}:b`, index: 1, time: 1, price: 100, side: "LOWER", segmentId: 0, confirmedAtIndex: 1 },
      scaleMode: "LINEAR",
      slope: 0,
      intercept: 100,
    },
    features: {
      hits: tradeEligible ? 3 : 2, points: 0, points2x: 0, pointsHigh: 0, pointsLow: 0, pointsHigh2x: 0, pointsLow2x: 0,
      bounceUp: 0, bounceDown: 0, peaksUp: 0, peaksDown: 0, violations: 0, length: 2, seriesLength: 2,
      priceDev25: 1, priceDev50: 1, priceDev75: 1, rawPriceDev25: 0, rawPriceDev50: 0, rawPriceDev75: 0,
      currentDistance: 0, currentDistanceAtr: 0, tradeEligible, touches: [],
    },
    nomination: { lineId: id, ownerFormulaId: "f", ownerTrendSetId: "f", bestPercentile: 1, rawOwnerScore: 1 },
    semanticTrendSetId: "f",
    displayColor: "#fff",
    score: { totalScore: 80, rejectionScore: 80, touchScore: 80, violationScore: 100, confluenceScore: 0, proximityScore: 100, reasons: [] },
    membership: { inAll: true, inMoreLines: true, inMostRelevant: true },
  };
}

describe("trendline Four-tab adapter", () => {
  it("excludes unconfirmed two-anchor candidates from route evidence", () => {
    const output: EngineOutput = {
      snapshotId: "trendline-snapshot",
      symbol: "BTCUSDT",
      timeframe: "1H",
      allLines: [line("candidate", false), line("confirmed", true)],
      moreLines: [line("candidate", false), line("confirmed", true)],
      mostRelevantLines: [line("candidate", false), line("confirmed", true)],
      diagnostics: { candleCount: 2, segmentCount: 1, reactionHighCount: 0, reactionLowCount: 0, latentPairCount: 2, generatedGeometryCount: 2, cappedGeometryCount: 2, dedupedGeometryCount: 2, allCount: 2, moreCount: 2, mostRelevantCount: 2, capApplied: false, runtimeMs: 0, warnings: [] },
    };

    const adapted = adaptTrendline(output);
    expect(adapted.levels.map((item) => item.id)).toEqual(["trendline:1H:confirmed"]);
    expect(adapted.objects.map((item) => item.objectId)).toEqual(["trendline:1H:confirmed"]);
  });
});
