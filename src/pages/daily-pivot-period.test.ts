import { describe, expect, it } from "vitest";
import {
  currentBinanceDailyPivotPeriod,
  dailyPivotRolloverRetryDelay,
  delayUntilNextBinanceDailyRollover,
} from "./daily-pivot-period";

const DAY_MS = 86_400_000;

describe("currentBinanceDailyPivotPeriod", () => {
  it("switches the effective and reference periods at the UTC rollover", () => {
    const before = currentBinanceDailyPivotPeriod(DAY_MS * 5 - 1);
    const atRollover = currentBinanceDailyPivotPeriod(DAY_MS * 5);

    expect(before).toMatchObject({
      effectivePeriodId: String(DAY_MS * 4),
      effectiveFromMs: DAY_MS * 4,
      referencePeriodId: String(DAY_MS * 3),
      nextRolloverMs: DAY_MS * 5,
    });
    expect(atRollover).toMatchObject({
      effectivePeriodId: String(DAY_MS * 5),
      effectiveFromMs: DAY_MS * 5,
      referencePeriodId: String(DAY_MS * 4),
      nextRolloverMs: DAY_MS * 6,
    });
  });

  it("never schedules a zero-delay rollover loop", () => {
    expect(delayUntilNextBinanceDailyRollover(DAY_MS * 5 - 1)).toBe(1);
    expect(delayUntilNextBinanceDailyRollover(DAY_MS * 5)).toBe(DAY_MS);
  });

  it("retries daily data only after the REST close safety margin", () => {
    expect(dailyPivotRolloverRetryDelay(2_000)).toBe(5_000);
    expect(dailyPivotRolloverRetryDelay(2_000)).toBeGreaterThan(2_000);
    expect(() => dailyPivotRolloverRetryDelay(-1)).toThrow("Daily Pivot close safety margin");
  });
});
