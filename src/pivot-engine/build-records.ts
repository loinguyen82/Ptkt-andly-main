import { calculateClassicDailyPivot } from "./calculator";
import type { DailyBar, DailyPivotRecord } from "./types";

export interface CurrentDailyPivotPeriod {
  /**
   * The Daily period whose levels are being displayed. This is supplied by
   * the venue/session adapter rather than inferred from a machine's locale.
   */
  effectivePeriodId: string;
  effectiveFromMs: number;
  /**
   * The one completed Daily period permitted to supply the current levels.
   * Requiring it avoids silently carrying a stale Pivot set across a missing
   * provider day after a rollover.
   */
  referencePeriodId: string;
}

function seriesKey(bar: DailyBar): string {
  return [bar.symbol, bar.venue ?? "", bar.assetClass, bar.sessionMode, bar.timezone ?? ""].join("|");
}

function pivotRecordFromReference(
  reference: DailyBar,
  effective: Pick<DailyBar, "symbol" | "venue" | "periodId" | "startTimeMs" | "sessionMode" | "timezone">,
): DailyPivotRecord {
  const levels = calculateClassicDailyPivot(reference.high, reference.low, reference.close);
  return {
    ...levels,
    symbol: effective.symbol,
    venue: effective.venue,
    referencePeriodId: reference.periodId,
    effectivePeriodId: effective.periodId,
    referenceStartTimeMs: reference.startTimeMs,
    effectiveFromMs: effective.startTimeMs,
    referenceHigh: reference.high,
    referenceLow: reference.low,
    referenceClose: reference.close,
    referenceMode: "provider-daily",
    nonCanonical: false,
    sessionMode: effective.sessionMode,
    timezone: effective.timezone,
    dataRevision: reference.dataRevision,
  };
}

function groupedCompletedDailyBars(dailyBars: readonly DailyBar[]): Map<string, DailyBar[]> {
  const groups = new Map<string, Map<string, DailyBar>>();
  for (const bar of dailyBars) {
    // Both historic records and the current-period record must only ever use
    // provider-confirmed Daily bars. A forming Daily bar is never a source.
    if (bar.resolution !== "D" || !bar.isComplete) continue;
    const key = seriesKey(bar);
    const periods = groups.get(key) ?? new Map<string, DailyBar>();
    periods.set(`${bar.periodId}:${bar.startTimeMs}`, bar);
    groups.set(key, periods);
  }

  return new Map(
    [...groups].map(([key, periods]) => [
      key,
      [...periods.values()].sort((a, b) => a.startTimeMs - b.startTimeMs || a.periodId.localeCompare(b.periodId)),
    ]),
  );
}

function sortRecords(records: DailyPivotRecord[]): DailyPivotRecord[] {
  return records.sort((a, b) => a.effectiveFromMs - b.effectiveFromMs
    || a.symbol.localeCompare(b.symbol)
    || (a.venue ?? "").localeCompare(b.venue ?? ""));
}

/**
 * Period i's Pivot set is derived from the previous completed Daily bar in the
 * same instrument/session series. Provider revisions for the same period are
 * collapsed before adjacency is calculated.
 */
export function buildDailyPivotRecords(dailyBars: readonly DailyBar[]): DailyPivotRecord[] {
  const output: DailyPivotRecord[] = [];
  for (const sorted of groupedCompletedDailyBars(dailyBars).values()) {
    for (let currentIndex = 1; currentIndex < sorted.length; currentIndex += 1) {
      const reference = sorted[currentIndex - 1];
      const effective = sorted[currentIndex];
      output.push(pivotRecordFromReference(reference, effective));
    }
  }
  return sortRecords(output);
}

/**
 * Builds the in-progress Daily period's Pivot record from the immediately
 * preceding completed provider bar. The current Daily candle is deliberately
 * absent from the input/output calculation so these levels cannot repaint.
 */
export function buildCurrentDailyPivotRecords(
  dailyBars: readonly DailyBar[],
  currentPeriod: CurrentDailyPivotPeriod,
): DailyPivotRecord[] {
  if (!currentPeriod.effectivePeriodId) throw new Error("Current Daily Pivot period id is required");
  if (!currentPeriod.referencePeriodId) throw new Error("Current Daily Pivot reference period id is required");
  if (!Number.isFinite(currentPeriod.effectiveFromMs)) throw new Error("Current Daily Pivot start must be finite");

  const output: DailyPivotRecord[] = [];
  for (const sorted of groupedCompletedDailyBars(dailyBars).values()) {
    const reference = sorted.find((bar) => bar.periodId === currentPeriod.referencePeriodId);
    if (!reference || reference.startTimeMs >= currentPeriod.effectiveFromMs) continue;
    output.push(pivotRecordFromReference(reference, {
      symbol: reference.symbol,
      venue: reference.venue,
      periodId: currentPeriod.effectivePeriodId,
      startTimeMs: currentPeriod.effectiveFromMs,
      sessionMode: reference.sessionMode,
      timezone: reference.timezone,
    }));
  }
  return sortRecords(output);
}
