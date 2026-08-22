import {
  BINANCE_DAILY_PERIOD_MS,
  getBinanceDailyPeriodId,
  getNextBinanceDailyRollover,
} from "@/pivot-engine/binance-daily-adapter";

export interface DailyPivotPeriod {
  effectivePeriodId: string;
  effectiveFromMs: number;
  referencePeriodId: string;
  nextRolloverMs: number;
}

/**
 * Resolves the UTC Daily Pivot period independently of React render cadence.
 * Keeping this pure makes rollover handling testable and prevents an ambient
 * Date.now() value from being hidden inside a memo dependency list.
 */
export function currentBinanceDailyPivotPeriod(now: number): DailyPivotPeriod {
  const effectivePeriodId = getBinanceDailyPeriodId(now);
  const effectiveFromMs = Number(effectivePeriodId);
  return {
    effectivePeriodId,
    effectiveFromMs,
    referencePeriodId: String(effectiveFromMs - BINANCE_DAILY_PERIOD_MS),
    nextRolloverMs: getNextBinanceDailyRollover(now),
  };
}

export function delayUntilNextBinanceDailyRollover(now: number): number {
  return Math.max(1, currentBinanceDailyPivotPeriod(now).nextRolloverMs - now);
}

/**
 * Allows the closed-candle boundary and the exchange a short settlement
 * window before the post-rollover Daily re-read. The result is intentionally
 * later than the parser safety margin, never exactly on it.
 */
export function dailyPivotRolloverRetryDelay(closeSafetyMarginMs: number): number {
  if (!Number.isFinite(closeSafetyMarginMs) || closeSafetyMarginMs < 0) {
    throw new Error("Daily Pivot close safety margin must be non-negative and finite");
  }
  return Math.ceil(closeSafetyMarginMs) + 3_000;
}
