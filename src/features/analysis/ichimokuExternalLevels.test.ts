import { describe, expect, it } from "vitest";
import type { DailyPivotRecord } from "@/pivot-engine";
import { dailyPivotIchimokuExternalLevels } from "./ichimokuExternalLevels";

const pivot: DailyPivotRecord = {
  symbol: "BTCUSDT",
  venue: "BINANCE",
  referencePeriodId: "1",
  effectivePeriodId: "2",
  referenceStartTimeMs: 0,
  effectiveFromMs: 86_400_000,
  referenceHigh: 110,
  referenceLow: 90,
  referenceClose: 100,
  p: 100,
  r1: 110,
  r2: 120,
  r3: 130,
  s1: 90,
  s2: 80,
  s3: 70,
  referenceMode: "provider-daily",
  nonCanonical: false,
  sessionMode: "native",
  timezone: "UTC",
};

describe("Daily Pivot -> Ichimoku external levels", () => {
  it("keeps projected Daily Pivot provenance on 1D", () => {
    const levels = dailyPivotIchimokuExternalLevels(pivot);
    expect(levels).toHaveLength(7);
    expect(levels.every((level) => level.source === "PIVOT")).toBe(true);
    expect(levels.every((level) => level.family === "GEOMETRY")).toBe(true);
    expect(levels.every((level) => level.timeframe === "1D")).toBe(true);
    expect(levels.map((level) => level.id)).toContain("pivot:2:r1");
  });

  it("returns no synthetic levels without a Daily Pivot record", () => {
    expect(dailyPivotIchimokuExternalLevels(null)).toEqual([]);
  });
});
