import { describe, expect, it } from "vitest";
import type { EngineOutput, Trendline } from "@/spidertrend-auto-trendline";
import { DEFAULT_TRENDLINE_UI_SETTINGS } from "@/trendlineSettings";
import { buildTrendlineLiveProjection } from "./trendlineLivePresentation";

const line: Trendline = {
  id: "support-live",
  geometry: {
    id: "support-live:geometry",
    side: "LOWER",
    anchorA: { id: "a", index: 0, time: 1_000, price: 100, side: "LOWER", segmentId: 0, confirmedAtIndex: 1 },
    anchorB: { id: "b", index: 1, time: 2_000, price: 102, side: "LOWER", segmentId: 0, confirmedAtIndex: 2 },
    scaleMode: "LINEAR",
    slope: 2,
    intercept: 100,
  },
  features: {
    hits: 3,
    points: 2,
    points2x: 0,
    pointsHigh: 0,
    pointsLow: 2,
    pointsHigh2x: 0,
    pointsLow2x: 0,
    bounceUp: 1,
    bounceDown: 0,
    peaksUp: 0,
    peaksDown: 0,
    violations: 0,
    length: 2,
    seriesLength: 2,
    priceDev25: 0,
    priceDev50: 0,
    priceDev75: 0,
    rawPriceDev25: 0,
    rawPriceDev50: 0,
    rawPriceDev75: 0,
    currentDistance: 1,
    currentDistanceAtr: 0.1,
    tradeEligible: true,
    touches: [],
  },
  nomination: {
    lineId: "support-live",
    ownerFormulaId: "test",
    ownerTrendSetId: "test",
    bestPercentile: 1,
    rawOwnerScore: 80,
  },
  semanticTrendSetId: "test",
  displayColor: "#22c55e",
  score: {
    totalScore: 80,
    rejectionScore: 80,
    touchScore: 80,
    violationScore: 100,
    confluenceScore: 0,
    proximityScore: 100,
    reasons: [],
  },
  membership: { inAll: true, inMoreLines: true, inMostRelevant: true },
};

const output: EngineOutput = {
  snapshotId: "closed-snapshot-1",
  symbol: "BTCUSDT",
  timeframe: "1H",
  allLines: [line],
  moreLines: [line],
  mostRelevantLines: [line],
  diagnostics: {
    candleCount: 2,
    segmentCount: 1,
    reactionHighCount: 0,
    reactionLowCount: 2,
    latentPairCount: 1,
    generatedGeometryCount: 1,
    cappedGeometryCount: 1,
    dedupedGeometryCount: 1,
    allCount: 1,
    moreCount: 1,
    mostRelevantCount: 1,
    capApplied: false,
    runtimeMs: 1,
    warnings: [],
  },
};

const cursor = {
  currentIndex: 2,
  currentTime: 3_000,
  includesRunningCandle: true,
};

describe("buildTrendlineLiveProjection", () => {
  it("updates near-touch and pending entries from live price without changing engine identity", () => {
    const geometryBefore = structuredClone(line.geometry);
    const far = buildTrendlineLiveProjection(output, DEFAULT_TRENDLINE_UI_SETTINGS, cursor, 100);
    const near = buildTrendlineLiveProjection(output, DEFAULT_TRENDLINE_UI_SETTINGS, cursor, 105);

    expect(far.presentationKey).toBe(near.presentationKey);
    expect(far.lines[0]).toMatchObject({ id: "support-live", endPrice: 104, nearTouch: false });
    expect(near.lines[0]).toMatchObject({ id: "support-live", endPrice: 104, nearTouch: true });
    expect(far.entries).toEqual([]);
    expect(near.entries).toEqual([{ price: 104, type: "LONG", score: 80 }]);
    expect(far.entryKey).not.toBe(near.entryKey);
    expect(output.snapshotId).toBe("closed-snapshot-1");
    expect(line.geometry).toEqual(geometryBefore);
  });
});
