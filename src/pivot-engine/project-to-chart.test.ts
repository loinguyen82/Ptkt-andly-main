import { describe, expect, it } from "vitest";
import {
  createDailyPeriodResolver,
  pivotRecordsByEffectivePeriod,
  projectPivotsToChart,
} from "./project-to-chart";
import type { ChartCandle, DailyBar, DailyPivotRecord } from "./types";

const DAY_MS = 86_400_000;

function makeRecord(effectivePeriodId: string): DailyPivotRecord {
  return {
    p: 105, r1: 110, r2: 115, r3: 120, s1: 100, s2: 95, s3: 90,
    symbol: "BTCUSDT",
    venue: "BINANCE",
    referencePeriodId: "ref",
    effectivePeriodId,
    referenceStartTimeMs: 0,
    effectiveFromMs: 0,
    referenceHigh: 110,
    referenceLow: 100,
    referenceClose: 106,
    referenceMode: "provider-daily",
    nonCanonical: false,
    sessionMode: "native",
  };
}

describe("projectPivotsToChart", () => {
  it("maps each candle to the pivot record of its effective period", () => {
    const pivotByPeriodId = new Map([["p1", makeRecord("p1")]]);
    const candles: ChartCandle[] = [
      { timeMs: 1_000, open: 1, high: 2, low: 0, close: 1 },
    ];

    const [point] = projectPivotsToChart(candles, pivotByPeriodId, () => "p1");

    expect(point).toEqual({
      timeMs: 1_000,
      effectivePeriodId: "p1",
      p: 105, r1: 110, r2: 115, r3: 120, s1: 100, s2: 95, s3: 90,
    });
  });

  it("returns null when the period id cannot be resolved", () => {
    const pivotByPeriodId = new Map([["p1", makeRecord("p1")]]);
    const candles: ChartCandle[] = [
      { timeMs: 1_000, open: 1, high: 2, low: 0, close: 1 },
    ];

    const [point] = projectPivotsToChart(candles, pivotByPeriodId, () => null);
    expect(point).toBeNull();
  });

  it("returns null when there is no pivot record for that period (missing-reference)", () => {
    const pivotByPeriodId = new Map<string, DailyPivotRecord>();
    const candles: ChartCandle[] = [
      { timeMs: 1_000, open: 1, high: 2, low: 0, close: 1 },
    ];

    const [point] = projectPivotsToChart(candles, pivotByPeriodId, () => "missing");
    expect(point).toBeNull();
  });
});

describe("pivotRecordsByEffectivePeriod", () => {
  it("keys records by effectivePeriodId", () => {
    const records = [makeRecord("a"), makeRecord("b")];
    const map = pivotRecordsByEffectivePeriod(records);
    expect(map.get("a")?.effectivePeriodId).toBe("a");
    expect(map.get("b")?.effectivePeriodId).toBe("b");
  });
});

describe("createDailyPeriodResolver", () => {
  function makeBar(startTimeMs: number): DailyBar {
    return {
      symbol: "BTCUSDT",
      assetClass: "crypto",
      resolution: "D",
      periodId: String(startTimeMs),
      startTimeMs,
      open: 1, high: 2, low: 0, close: 1,
      isComplete: true,
      sessionMode: "native",
    };
  }

  it("resolves a timestamp to the latest period starting at or before it", () => {
    const resolver = createDailyPeriodResolver([
      makeBar(0),
      makeBar(DAY_MS),
      makeBar(DAY_MS * 2),
    ]);

    expect(resolver.getEffectivePeriodId(DAY_MS + 500)).toBe(String(DAY_MS));
    expect(resolver.getEffectivePeriodId(DAY_MS * 2 + 500)).toBe(String(DAY_MS * 2));
  });

  it("returns null for a timestamp before the first Daily bar", () => {
    const resolver = createDailyPeriodResolver([makeBar(DAY_MS)]);
    expect(resolver.getEffectivePeriodId(0)).toBeNull();
  });

  it("returns null outside an explicit provider period boundary", () => {
    const bar = { ...makeBar(DAY_MS), endTimeMs: DAY_MS * 2 - 1 };
    const resolver = createDailyPeriodResolver([bar]);
    expect(resolver.getEffectivePeriodId(DAY_MS * 2)).toBeNull();
  });
});
