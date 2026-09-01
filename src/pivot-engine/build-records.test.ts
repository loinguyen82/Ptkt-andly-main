import { describe, expect, it } from "vitest";
import { buildCurrentDailyPivotRecords, buildDailyPivotRecords } from "./build-records";
import type { DailyBar } from "./types";

const DAY_MS = 86_400_000;

function makeBar(overrides: Partial<DailyBar> & Pick<DailyBar, "startTimeMs">): DailyBar {
  return {
    symbol: "BTCUSDT",
    venue: "BINANCE",
    assetClass: "crypto",
    resolution: "D",
    periodId: String(overrides.startTimeMs),
    open: 100,
    high: 110,
    low: 100,
    close: 106,
    isComplete: true,
    sessionMode: "native",
    ...overrides,
  };
}

describe("buildDailyPivotRecords", () => {
  it("derives period i's levels from bar i-1, not bar i", () => {
    const day0 = makeBar({ startTimeMs: 0, high: 110, low: 100, close: 106 });
    const day1 = makeBar({ startTimeMs: DAY_MS, high: 999, low: 999, close: 999 });

    const records = buildDailyPivotRecords([day0, day1]);

    expect(records).toHaveLength(1);
    expect(records[0].referencePeriodId).toBe(day0.periodId);
    expect(records[0].effectivePeriodId).toBe(day1.periodId);
    expect(records[0].p).toBeCloseTo((110 + 100 + 106) / 3, 10);
    expect(records[0].method).toBe("classic");
  });

  it("produces no record for the first Daily period", () => {
    const day0 = makeBar({ startTimeMs: 0 });
    const records = buildDailyPivotRecords([day0]);
    expect(records).toHaveLength(0);
  });

  it("skips a period whose reference bar is not complete", () => {
    const day0 = makeBar({ startTimeMs: 0, isComplete: false });
    const day1 = makeBar({ startTimeMs: DAY_MS });

    const records = buildDailyPivotRecords([day0, day1]);
    expect(records).toHaveLength(0);
  });

  it("changes the level set exactly once per boundary across three periods", () => {
    const day0 = makeBar({ startTimeMs: 0, high: 110, low: 100, close: 106 });
    const day1 = makeBar({ startTimeMs: DAY_MS, high: 120, low: 108, close: 115 });
    const day2 = makeBar({ startTimeMs: DAY_MS * 2, high: 130, low: 118, close: 125 });

    const records = buildDailyPivotRecords([day0, day1, day2]);

    expect(records).toHaveLength(2);
    expect(records[0].effectivePeriodId).toBe(day1.periodId);
    expect(records[0].referencePeriodId).toBe(day0.periodId);
    expect(records[1].effectivePeriodId).toBe(day2.periodId);
    expect(records[1].referencePeriodId).toBe(day1.periodId);
    expect(records[0].p).not.toBeCloseTo(records[1].p, 5);
  });

  it("is not affected by input order (sorts by startTimeMs first)", () => {
    const day0 = makeBar({ startTimeMs: 0, high: 110, low: 100, close: 106 });
    const day1 = makeBar({ startTimeMs: DAY_MS, high: 120, low: 108, close: 115 });

    const inOrder = buildDailyPivotRecords([day0, day1]);
    const reversed = buildDailyPivotRecords([day1, day0]);

    expect(inOrder).toEqual(reversed);
  });

  it("marks provider-daily reference mode and non-canonical false", () => {
    const day0 = makeBar({ startTimeMs: 0 });
    const day1 = makeBar({ startTimeMs: DAY_MS });

    const [record] = buildDailyPivotRecords([day0, day1]);
    expect(record.referenceMode).toBe("provider-daily");
    expect(record.nonCanonical).toBe(false);
  });

  it("never derives one symbol's pivots from another symbol", () => {
    const btc0 = makeBar({ startTimeMs: 0, symbol: "BTCUSDT", high: 110, low: 100, close: 106 });
    const eth0 = makeBar({ startTimeMs: 0, symbol: "ETHUSDT", high: 20, low: 10, close: 16 });
    const btc1 = makeBar({ startTimeMs: DAY_MS, symbol: "BTCUSDT" });
    const eth1 = makeBar({ startTimeMs: DAY_MS, symbol: "ETHUSDT" });
    const records = buildDailyPivotRecords([btc0, eth0, btc1, eth1]);
    expect(records).toHaveLength(2);
    expect(records.find((record) => record.symbol === "BTCUSDT")?.referenceHigh).toBe(110);
    expect(records.find((record) => record.symbol === "ETHUSDT")?.referenceHigh).toBe(20);
  });

  it("collapses provider revisions of the same period", () => {
    const original = makeBar({ startTimeMs: 0, high: 110, dataRevision: "1" });
    const corrected = makeBar({ startTimeMs: 0, high: 120, dataRevision: "2" });
    const day1 = makeBar({ startTimeMs: DAY_MS });
    const records = buildDailyPivotRecords([original, corrected, day1]);
    expect(records).toHaveLength(1);
    expect(records[0].referenceHigh).toBe(120);
    expect(records[0].dataRevision).toBe("2");
  });

  it("derives the current UTC period only from its preceding completed Daily bar", () => {
    const previousDay = makeBar({
      startTimeMs: DAY_MS * 4,
      high: 120,
      low: 100,
      close: 110,
    });
    const formingToday = makeBar({
      startTimeMs: DAY_MS * 5,
      high: 9_999,
      low: 1,
      close: 8_888,
      isComplete: false,
    });

    const [current] = buildCurrentDailyPivotRecords([formingToday, previousDay], {
      effectivePeriodId: String(DAY_MS * 5),
      effectiveFromMs: DAY_MS * 5,
      referencePeriodId: String(DAY_MS * 4),
    });

    expect(current.effectivePeriodId).toBe(String(DAY_MS * 5));
    expect(current.referencePeriodId).toBe(previousDay.periodId);
    expect(current.referenceHigh).toBe(120);
    expect(current.p).toBeCloseTo((120 + 100 + 110) / 3, 10);
  });

  it("routes DeMark through the previous completed bar's Open without reading the forming day", () => {
    const previousDay = makeBar({
      startTimeMs: DAY_MS * 4,
      open: 104,
      high: 110,
      low: 100,
      close: 106,
    });
    const formingToday = makeBar({
      startTimeMs: DAY_MS * 5,
      open: 50_000,
      high: 99_999,
      low: 1,
      close: 88_888,
      isComplete: false,
    });

    const [current] = buildCurrentDailyPivotRecords([formingToday, previousDay], {
      effectivePeriodId: String(DAY_MS * 5),
      effectiveFromMs: DAY_MS * 5,
      referencePeriodId: String(DAY_MS * 4),
    }, "demark");

    expect(current.method).toBe("demark");
    expect(current.referenceOpen).toBe(104);
    expect(current.p).toBe(106.5);
    expect(current.r1).toBe(113);
    expect(current.s1).toBe(103);
    expect(current.r2).toBeUndefined();
    expect(current.s2).toBeUndefined();
  });

  it("does not carry a stale Pivot set into a current period whose prior Daily bar is missing", () => {
    const olderDay = makeBar({ startTimeMs: DAY_MS * 3 });

    expect(buildCurrentDailyPivotRecords([olderDay], {
      effectivePeriodId: String(DAY_MS * 5),
      effectiveFromMs: DAY_MS * 5,
      referencePeriodId: String(DAY_MS * 4),
    })).toEqual([]);
  });
});
