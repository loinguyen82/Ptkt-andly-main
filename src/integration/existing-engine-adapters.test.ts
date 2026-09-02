import { describe, expect, it } from "vitest";
import { adaptFib, adaptIchimoku, adaptPivot, adaptTrendline } from "./existing-engine-adapters";
import { clusterLevels } from "./four-tab-snapshot-v2";
import { IchimokuRuleEngine, type Candle as IchimokuCandle } from "@/spidertrend-ichimoku";
import type { EngineOutput, Trendline } from "@/spidertrend-auto-trendline";
import type { AutoFibSnapshot } from "@/auto-fib";
import type { DailyPivotRecord } from "@/pivot-engine";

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

function ichimokuCandles(count = 160): IchimokuCandle[] {
  const interval = 60 * 60 * 1_000;
  return Array.from({ length: count }, (_, index) => {
    const center = 100 + index * 0.08 + Math.sin(index / 7) * 3;
    return {
      symbol: "BTCUSDT",
      timeframe: "1H",
      openTime: index * interval,
      closeTime: (index + 1) * interval - 1,
      open: center - 0.3,
      high: center + 1,
      low: center - 1,
      close: center + 0.3,
      volume: 100 + index,
      isClosed: true,
    };
  });
}

function fibSnapshot(): AutoFibSnapshot {
  return {
    snapshotId: "fib-snapshot",
    anchorVersion: 1,
    symbol: "BTCUSDT",
    timeframe: "1H",
    profile: { analysisType: "standard", profileVersion: "test" },
    input: "wick",
    orientation: "movement-direction",
    direction: "bullish",
    start: { index: 0, time: 0, price: 100, kind: "low", confirmedAtIndex: 0 },
    end: { index: 1, time: 1, price: 110, kind: "high", confirmedAtIndex: 1 },
    levels: [
      { ratio: 0.618, rawPrice: 105, displayPrice: 105, role: "retracement" },
      { ratio: 0.65, rawPrice: 105.05, displayPrice: 105.05, role: "retracement" },
    ],
    calculatedAt: 1,
    sourceBarCutoffIndex: 1,
    completionPolicyId: "test",
  };
}

function pivotRecord(): DailyPivotRecord {
  return {
    symbol: "BTCUSDT",
    method: "camarilla",
    referencePeriodId: "2026-08-28",
    effectivePeriodId: "2026-08-29",
    referenceStartTimeMs: 0,
    effectiveFromMs: 1,
    referenceHigh: 110,
    referenceLow: 90,
    referenceClose: 100,
    referenceMode: "provider-daily",
    nonCanonical: false,
    sessionMode: "native",
    p: 100,
    r1: 100.05,
    r2: 120,
    r3: 130,
    r4: 140,
    s1: 99.95,
    s2: 80,
    s3: 70,
    s4: 60,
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

describe("protected-source Composer independence", () => {
  it("counts nearby Fib ratios as one Composer source without merging their evidence identities", () => {
    const adapted = adaptFib(fibSnapshot());
    expect(new Set(adapted.levels.map((item) => item.independenceKey)).size).toBe(1);
    expect(new Set(adapted.evidence.map((item) => item.independenceKey)).size).toBe(adapted.evidence.length);

    const clusters = clusterLevels(adapted.levels, 0.1);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].independentSourceCount).toBe(1);
  });

  it("counts one Pivot period as one Composer source", () => {
    const adapted = adaptPivot(pivotRecord(), "pivot-snapshot");
    expect(new Set(adapted.levels.map((item) => item.independenceKey)).size).toBe(1);
    expect(new Set(adapted.evidence.map((item) => item.independenceKey)).size).toBe(adapted.evidence.length);

    const nearCenter = clusterLevels(adapted.levels, 0.1).find((cluster) => cluster.members.some((item) => item.id.endsWith(":p")));
    expect(nearCenter?.independentSourceCount).toBe(1);
  });

  it("publishes Camarilla R4 and S4 to the Four-tab level set", () => {
    const adapted = adaptPivot(pivotRecord(), "pivot-snapshot");
    expect(adapted.levels.map((item) => item.id)).toEqual(expect.arrayContaining([
      "pivot:2026-08-29:r4",
      "pivot:2026-08-29:s4",
    ]));
    expect(adapted.objects.map((item) => item.objectId)).toEqual(expect.arrayContaining([
      "pivot:2026-08-29:r4",
      "pivot:2026-08-29:s4",
    ]));
    expect(adapted.evidence.map((item) => item.id)).toEqual(expect.arrayContaining([
      "pivot:2026-08-29:r4",
      "pivot:2026-08-29:s4",
    ]));
  });
});

describe("Ichimoku Four-tab adapter", () => {
  it("publishes the current Kumo as one price zone alongside Tenkan and Kijun", () => {
    const snapshot = new IchimokuRuleEngine().analyze({
      candles: ichimokuCandles(),
      tickSize: 0.1,
      generatedAt: 1,
    });
    const cloudLower = snapshot.ichimoku.currentCloudLower.at(-1);
    const cloudUpper = snapshot.ichimoku.currentCloudUpper.at(-1);
    expect(cloudLower).toBeDefined();
    expect(cloudUpper).toBeDefined();

    const adapted = adaptIchimoku(snapshot);
    const cloud = adapted.levels.find((item) => item.id === "ichimoku:1H:KumoCurrent");

    expect(adapted.levels.map((item) => item.id)).toEqual(expect.arrayContaining([
      "ichimoku:1H:Tenkan",
      "ichimoku:1H:Kijun",
      "ichimoku:1H:KumoCurrent",
    ]));
    expect(cloud?.zone).toEqual({ low: cloudLower, high: cloudUpper });
    expect(adapted.objects.find((item) => item.objectId === cloud?.id)?.rendererKind).toBe("ZONE");
    expect(adapted.evidence.find((item) => item.id === cloud?.id)?.priceZone).toEqual(cloud?.zone);
    expect(new Set(adapted.levels.map((item) => item.independenceKey)).size).toBe(1);
    expect(new Set(adapted.evidence.map((item) => item.independenceKey)).size).toBe(adapted.evidence.length);
  });
});
