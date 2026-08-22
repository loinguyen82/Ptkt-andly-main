import type {
  ChartCandle,
  DailyBar,
  DailyPivotRecord,
  ProjectedPivotPoint,
} from "./types";

export interface DailyPeriodResolver {
  getEffectivePeriodId(timestampMs: number): string | null;
}

/**
 * Resolves a timestamp to the Daily period that contains it, using the
 * actual boundaries of the provider's Daily bars — never a hardcoded
 * rollover assumption (spec §7.2/§9.2). A timestamp belongs to the latest
 * Daily period whose startTimeMs is <= timestamp.
 */
export function createDailyPeriodResolver(
  dailyBars: readonly DailyBar[],
): DailyPeriodResolver {
  const sorted = [...dailyBars]
    .filter((bar) => bar.resolution === "D" && Number.isFinite(bar.startTimeMs))
    .sort((a, b) => a.startTimeMs - b.startTimeMs);

  return {
    getEffectivePeriodId(timestampMs: number): string | null {
      let low = 0;
      let high = sorted.length - 1;
      let result: string | null = null;

      while (low <= high) {
        const mid = (low + high) >> 1;
        if (sorted[mid].startTimeMs <= timestampMs) {
          result = sorted[mid].periodId;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }

      if (result === null) return null;
      const index = high;
      const bar = sorted[index];
      const inferredEnd = bar.endTimeMs ?? sorted[index + 1]?.startTimeMs;
      if (inferredEnd !== undefined) {
        const inclusiveEnd = bar.endTimeMs !== undefined ? inferredEnd : inferredEnd - 1;
        if (timestampMs > inclusiveEnd) return null;
      }
      return result;
    },
  };
}

export function pivotRecordsByEffectivePeriod(
  records: readonly DailyPivotRecord[],
): Map<string, DailyPivotRecord> {
  return new Map(records.map((record) => [record.effectivePeriodId, record]));
}

/**
 * Projects each chart candle to the Pivot levels of the Daily period it
 * belongs to. Levels stay flat across every candle of the same period —
 * the stair-step boundary happens naturally because effectivePeriodId (and
 * therefore the looked-up record) only changes at the Daily rollover.
 */
export function projectPivotsToChart(
  candles: readonly ChartCandle[],
  pivotByPeriodId: ReadonlyMap<string, DailyPivotRecord>,
  getDailyPeriodId: (timestampMs: number) => string | null,
): Array<ProjectedPivotPoint | null> {
  return candles.map((candle) => {
    const periodId = getDailyPeriodId(candle.timeMs);

    if (!periodId) {
      return null;
    }

    const pivot = pivotByPeriodId.get(periodId);

    if (!pivot) {
      return null;
    }

    return {
      timeMs: candle.timeMs,
      effectivePeriodId: periodId,
      p: pivot.p,
      r1: pivot.r1,
      r2: pivot.r2,
      r3: pivot.r3,
      s1: pivot.s1,
      s2: pivot.s2,
      s3: pivot.s3,
    };
  });
}
