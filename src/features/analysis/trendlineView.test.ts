import { describe, expect, it } from "vitest";
import type { EngineOutput, Trendline } from "@/spidertrend-auto-trendline";
import { DEFAULT_TRENDLINE_UI_SETTINGS } from "@/trendlineSettings";
import { selectTrendlineViewLines } from "./trendlineView";

function line(id: string, score: number, inMostRelevant = true): Trendline {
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
      currentDistance: 0, currentDistanceAtr: 0, tradeEligible: true, touches: [],
    },
    nomination: { lineId: id, ownerFormulaId: "f", ownerTrendSetId: "set", bestPercentile: 1, rawOwnerScore: 1 },
    semanticTrendSetId: "set",
    displayColor: "#fff",
    score: { totalScore: score, rejectionScore: score, touchScore: score, violationScore: score, confluenceScore: 0, proximityScore: score, reasons: [] },
    membership: { inAll: true, inMoreLines: true, inMostRelevant },
  };
}

function output(lines: readonly Trendline[]): EngineOutput {
  return {
    snapshotId: "trendline-view",
    symbol: "BTCUSDT",
    timeframe: "1H",
    allLines: lines,
    moreLines: lines,
    mostRelevantLines: lines,
    diagnostics: {
      candleCount: 2, segmentCount: 1, reactionHighCount: 0, reactionLowCount: 1,
      latentPairCount: 1, generatedGeometryCount: 1, cappedGeometryCount: 1,
      dedupedGeometryCount: 1, allCount: lines.length, moreCount: lines.length,
      mostRelevantCount: lines.length, capApplied: false, runtimeMs: 0, warnings: [],
    },
  };
}

describe("trendline presentation filtering", () => {
  it("uses the user score threshold only as a presentation filter", () => {
    const lines = [line("score-95", 95), line("score-59", 59)];
    const settings = { ...DEFAULT_TRENDLINE_UI_SETTINGS, minimumScore: 60, primaryLineCount: 8 };

    expect(selectTrendlineViewLines(output(lines), settings).map((item) => item.id)).toEqual(["score-95"]);
    expect(selectTrendlineViewLines(output(lines), { ...settings, minimumScore: 0 }).map((item) => item.id)).toEqual(["score-95", "score-59"]);
  });

  it("marks expanded-universe lines as supplemental without mutating core output", () => {
    const primary = line("primary", 95, true);
    const expanded = line("expanded", 95, false);
    const source = output([primary, expanded]);
    const settings = { ...DEFAULT_TRENDLINE_UI_SETTINGS, qualityMode: "MORE_LINES" as const, minimumScore: 0, primaryLineCount: 8 };

    expect(selectTrendlineViewLines(source, settings).map((item) => [item.id, item.supplemental])).toEqual([
      ["primary", false],
      ["expanded", true],
    ]);
    expect(selectTrendlineViewLines(source, { ...settings, supplementalLines: false }).map((item) => item.id)).toEqual(["primary"]);
    expect(expanded.supplemental).toBeUndefined();
  });
});
