import { describe, expect, it } from "vitest";
import { SPIDERTREND_CANONICAL_V2 } from "./profile";
import { adaptTrendlineSnapshot } from "./legacy-output-adapter";
import type { Candle, RankedTrendline, TrendlineSnapshot } from "./types";

const candles: Candle[] = [
  { time: 0, open: 99, high: 100, low: 98, close: 99 },
  { time: 1, open: 100, high: 101, low: 99, close: 100 },
  { time: 2, open: 101, high: 102, low: 100, close: 101 },
];

function ranked(id: string, rank: number, side: "RESISTANCE" | "SUPPORT" = "RESISTANCE"): RankedTrendline {
  const anchorA = { index: 0, time: 0, price: 100, side, isPointN: true, isPoint2N: false };
  const anchorB = { index: 2, time: 2, price: side === "RESISTANCE" ? 102 : 98, side, isPointN: true, isPoint2N: false };
  const slopePerBar = (anchorB.price - anchorA.price) / 2;
  return {
    geometry: {
      id,
      side,
      anchorA,
      anchorB,
      slopePerBar,
      intercept: anchorA.price,
      sourcePairs: [[0, 2]],
    },
    interactions: [0, 1, 2].map((index) => ({
      index,
      linePrice: anchorA.price + slopePerBar * index,
      highTouch: side === "RESISTANCE",
      lowTouch: side === "SUPPORT",
      bounceUp: side === "SUPPORT" && index === 1,
      bounceDown: side === "RESISTANCE" && index === 1,
      peakUp: false,
      peakDown: false,
      violation: false,
      point: true,
      point2x: false,
      deviation: 0,
    })),
    context: {
      length: 3,
      seriesLength: 3,
      hits: 3,
      points: 3,
      points2x: 0,
      bounceUp: side === "SUPPORT" ? 1 : 0,
      bounceDown: side === "RESISTANCE" ? 1 : 0,
      peaksUp: 0,
      peaksDown: 0,
      violations: 0,
      priceDev25: 0,
      priceDev50: 0,
      priceDev75: 0,
    },
    evaluations: [{ formulaId: "canonical-relevance", trendSetKey: "#42a5f5", rawScore: 10 - rank, rank, percentile: rank / 2 }],
    allTrendSetMemberships: ["#42a5f5"],
    ownerTrendSetKey: "#42a5f5",
    ownerFormulaId: "canonical-relevance",
    passesProximity: true,
    proximityDistanceAtr: 0.25,
  };
}

function snapshot(lines: RankedTrendline[], qualityLines = lines): TrendlineSnapshot {
  return {
    profileId: SPIDERTREND_CANONICAL_V2.id,
    truthWindow: { startIndex: 0, endIndex: 2, mode: "LOCKED", snapshotId: "truth" },
    reactionFlags: { highN: [true, true, true], lowN: [false, false, false], high2N: [false, false, false], low2N: [false, false, false] },
    lines,
    quality: {
      allIds: qualityLines.map((line) => line.geometry.id),
      moreIds: qualityLines.map((line) => line.geometry.id),
      mostRelevantIds: qualityLines.map((line) => line.geometry.id),
    },
  };
}

describe("Trendline V2 legacy output adapter", () => {
  it("maps support/resistance, features, projection, memberships and score direction", () => {
    const resistance = ranked("resistance", 1);
    const support = ranked("support", 2, "SUPPORT");
    const output = adaptTrendlineSnapshot(snapshot([resistance, support], [resistance, support]), {
      symbol: "BTCUSDT",
      timeframe: "1H",
      tickSize: 0.1,
      candles,
      profile: SPIDERTREND_CANONICAL_V2,
    });

    expect(output.engineVersion).toBe("V2");
    expect(output.mostRelevantLines.map((line) => line.id)).toEqual(["v2:resistance", "v2:support"]);
    expect(output.mostRelevantLines[0]?.geometry.side).toBe("UPPER");
    expect(output.mostRelevantLines[1]?.geometry.side).toBe("LOWER");
    expect(output.mostRelevantLines[0]?.geometry.slope).toBe(1);
    expect(output.mostRelevantLines[0]?.features.pointsHigh).toBe(3);
    expect(output.mostRelevantLines[0]?.features.tradeEligible).toBe(true);
    expect(output.mostRelevantLines[0]?.score?.totalScore).toBe(100);
    expect(output.mostRelevantLines[1]?.score?.totalScore).toBe(0);
    expect(output.mostRelevantLines[0]?.membership.inMostRelevant).toBe(true);
  });

  it("includes effective V2 profile configuration in snapshot identity", () => {
    const enhancedProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength: 3 },
    };
    const originalProfile = {
      ...SPIDERTREND_CANONICAL_V2,
      reaction: { ...SPIDERTREND_CANONICAL_V2.reaction, hlLength: 12 },
    };
    const currentSnapshot = snapshot([]);

    const enhanced = adaptTrendlineSnapshot(currentSnapshot, {
      symbol: "BTCUSDT",
      timeframe: "1H",
      tickSize: 0.1,
      candles,
      profile: enhancedProfile,
    });
    const original = adaptTrendlineSnapshot(currentSnapshot, {
      symbol: "BTCUSDT",
      timeframe: "1H",
      tickSize: 0.1,
      candles,
      profile: originalProfile,
    });

    expect(enhanced.snapshotId).not.toBe(original.snapshotId);
  });

  it("keeps a valid empty V2 snapshot empty", () => {
    const output = adaptTrendlineSnapshot(snapshot([]), {
      symbol: "BTCUSDT",
      timeframe: "1H",
      tickSize: 0.1,
      candles,
      profile: SPIDERTREND_CANONICAL_V2,
    });

    expect(output.engineVersion).toBe("V2");
    expect(output.allLines).toEqual([]);
    expect(output.diagnostics.warnings).toContain("V2_NO_CONFIRMED_LINES");
  });

  it("drops non-positive projections before they reach chart consumers", () => {
    const invalid = ranked("invalid", 1);
    invalid.geometry = { ...invalid.geometry, slopePerBar: -100, intercept: 1 };
    const output = adaptTrendlineSnapshot(snapshot([invalid]), {
      symbol: "BTCUSDT",
      timeframe: "1H",
      tickSize: 0.1,
      candles,
      profile: SPIDERTREND_CANONICAL_V2,
    });

    expect(output.allLines).toEqual([]);
    expect(output.diagnostics.warnings).toContain("V2_INVALID_PROJECTION");
  });
});
