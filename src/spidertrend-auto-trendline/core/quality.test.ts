import { describe, expect, it } from "vitest";
import { DEFAULT_ENGINE_SETTINGS } from "../config";
import type { FormulaEvaluation, Trendline } from "../types";
import { selectMoreLines, selectMostRelevant } from "./quality";

function line(id: string, percentile: number, currentDistanceAtr: number): Trendline {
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
      hits: 3, points: 1, points2x: 0, pointsHigh: 0, pointsLow: 1, pointsHigh2x: 0, pointsLow2x: 0,
      bounceUp: 1, bounceDown: 0, peaksUp: 0, peaksDown: 0, violations: 0, length: 2, seriesLength: 2,
      priceDev25: 0, priceDev50: 0, priceDev75: 0, rawPriceDev25: 0, rawPriceDev50: 0, rawPriceDev75: 0,
      currentDistance: currentDistanceAtr, currentDistanceAtr, tradeEligible: true, touches: [],
    },
    nomination: { lineId: id, ownerFormulaId: "f", ownerTrendSetId: "set", bestPercentile: percentile, rawOwnerScore: percentile },
    semanticTrendSetId: "set",
    displayColor: "#fff",
    membership: { inAll: true, inMoreLines: false, inMostRelevant: false },
  };
}

describe("Most Relevant trendline selection", () => {
  it("does not let production defaults substitute a lower-ranked nearby line for the top-percent line", () => {
    const lines = [line("top-but-far", 1, 8), line("lower-but-near", 0.5, 0.2)];
    const settings = {
      ...DEFAULT_ENGINE_SETTINGS,
      mostRelevantTopPercent: 0.5,
      mostRelevantMaxLines: 10,
      proximityAtrFactor: 1,
    };

    expect(DEFAULT_ENGINE_SETTINGS.mostRelevantSelectionPolicy).toBe("TOP_PERCENT_THEN_PROXIMITY_NO_BACKFILL");
    expect(selectMostRelevant(lines, settings)).toEqual([]);
  });

  it("backfills a nearby lower-ranked line when the configured policy explicitly permits it", () => {
    const lines = [line("top-but-far", 1, 8), line("lower-but-near", 0.5, 0.2)];
    const settings = {
      ...DEFAULT_ENGINE_SETTINGS,
      mostRelevantTopPercent: 0.5,
      mostRelevantMaxLines: 10,
      proximityAtrFactor: 1,
      mostRelevantSelectionPolicy: "TOP_PERCENT_THEN_PROXIMITY_WITH_BACKFILL" as const,
    };

    expect(selectMostRelevant(lines, settings).map((item) => item.id)).toEqual(["lower-but-near"]);
  });

  it("does not fill a lower-ranked line under the explicit no-backfill policy", () => {
    const lines = [line("top-but-far", 1, 8), line("lower-but-near", 0.5, 0.2)];
    const settings = {
      ...DEFAULT_ENGINE_SETTINGS,
      mostRelevantTopPercent: 0.5,
      mostRelevantMaxLines: 10,
      proximityAtrFactor: 1,
      mostRelevantSelectionPolicy: "TOP_PERCENT_THEN_PROXIMITY_NO_BACKFILL" as const,
    };

    expect(selectMostRelevant(lines, settings)).toEqual([]);
  });

  it("does not let a deduped-away formula row consume the More Lines quota", () => {
    const settings = {
      ...DEFAULT_ENGINE_SETTINGS,
      moreLinesPolicy: { mode: "PER_FORMULA_QUOTA_UNION", quotaPerFormula: 1 } as const,
    };
    const evaluations: FormulaEvaluation[] = [
      { lineId: "removed-duplicate", formulaId: "formula", trendSetId: "set", rawScore: 100, rank: 1, percentile: 1 },
      { lineId: "surviving-line", formulaId: "formula", trendSetId: "set", rawScore: 90, rank: 2, percentile: 0.9 },
    ];

    expect(selectMoreLines([line("surviving-line", 0.9, 0.1)], evaluations, settings).map((item) => item.id)).toEqual(["surviving-line"]);
  });
});
