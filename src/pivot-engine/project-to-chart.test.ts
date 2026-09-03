import { describe, expect, it } from "vitest";
import {
  createDailyPeriodResolver,
  pivotRecordsByEffectivePeriod,
  projectPivotsToChart,
} from "./project-to-chart";
import type { ChartCandle, DailyBar, DailyPivotRecord } from "./types";

const DAY_MS = 86_400_000;

function makeRecord(
  effectivePeriodId: string,
  effectiveFromMs = 0,
  overrides: Partial<DailyPivotRecord> = {},
): DailyPivotRecord {
  return {
    p: 105, r1: 110, r2: 115, r3: 120, s1: 100, s2: 95, s3: 90,
    symbol: "BTCUSDT",
    venue: "BINANCE",
    referencePeriodId: "ref",
    effectivePeriodId,
    referenceStartTimeMs: 0,
    effectiveFromMs,
    referenceHigh: 110,
    referenceLow: 100,
    referenceClose: 106,
    referenceMode: "provider-daily",
    nonCanonical: false,
    sessionMode: "native",
    ...overrides,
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

  it("appends the active Daily Pivot when a higher-timeframe chart has no closed candle in its period yet", () => {
    const priorPeriodId = String(DAY_MS * 4);
    const activePeriodId = String(DAY_MS * 5);
    const prior = makeRecord(priorPeriodId, DAY_MS * 4);
    const active = makeRecord(activePeriodId, DAY_MS * 5, { p: 205, r1: 210, s1: 200 });
    const pivotByPeriodId = new Map([
      [priorPeriodId, prior],
      [activePeriodId, active],
    ]);
    const candles: ChartCandle[] = [
      { timeMs: DAY_MS * 4, open: 1, high: 2, low: 0, close: 1 },
    ];

    const points = projectPivotsToChart(
      candles,
      pivotByPeriodId,
      (timestampMs) => String(Math.floor(timestampMs / DAY_MS) * DAY_MS),
    );

    expect(points).toHaveLength(2);
    expect(points.at(-1)).toMatchObject({
      timeMs: DAY_MS * 5,
      effectivePeriodId: activePeriodId,
      p: 205,
      r1: 210,
      s1: 200,
    });
  });

  it("projects the first available current Pivot even when no historical Pivot record exists yet", () => {
    const priorPeriodId = String(DAY_MS * 4);
    const activePeriodId = String(DAY_MS * 5);
    const active = makeRecord(activePeriodId, DAY_MS * 5, { p: 205, r1: 210, s1: 200 });
    const pivotByPeriodId = new Map([[activePeriodId, active]]);
    const candles: ChartCandle[] = [
      { timeMs: DAY_MS * 4, open: 1, high: 2, low: 0, close: 1 },
    ];

    const points = projectPivotsToChart(
      candles,
      pivotByPeriodId,
      (timestampMs) => String(Math.floor(timestampMs / DAY_MS) * DAY_MS),
    );

    expect(points).toHaveLength(2);
    expect(points[0]).toBeNull();
    expect(points.at(-1)).toMatchObject({
      timeMs: DAY_MS * 5,
      effectivePeriodId: activePeriodId,
      p: 205,
      r1: 210,
      s1: 200,
    });
  });

  it("does not append a duplicate when the active Daily Pivot is already represented by a closed candle", () => {
    const activePeriodId = String(DAY_MS * 5);
    const active = makeRecord(activePeriodId, DAY_MS * 5);
    const pivotByPeriodId = new Map([[activePeriodId, active]]);
    const candles: ChartCandle[] = [
      { timeMs: DAY_MS * 5 + 60_000, open: 1, high: 2, low: 0, close: 1 },
    ];

    const points = projectPivotsToChart(candles, pivotByPeriodId, () => activePeriodId);

    expect(points).toHaveLength(1);
    expect(points[0]?.effectivePeriodId).toBe(activePeriodId);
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
