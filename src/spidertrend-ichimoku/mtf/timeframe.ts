import type { Timeframe } from "../types.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const TIMEFRAME_MS: Record<Timeframe, number> = {
  "1M": MINUTE,
  "3M": 3 * MINUTE,
  "5M": 5 * MINUTE,
  "15M": 15 * MINUTE,
  "30M": 30 * MINUTE,
  "1H": HOUR,
  "2H": 2 * HOUR,
  "4H": 4 * HOUR,
  "6H": 6 * HOUR,
  "8H": 8 * HOUR,
  "12H": 12 * HOUR,
  "1D": DAY,
  "1W": 7 * DAY,
};

export function timeframeToMs(timeframe: Timeframe): number {
  return TIMEFRAME_MS[timeframe];
}

export function timeframeRank(timeframe: Timeframe): number {
  return TIMEFRAME_MS[timeframe];
}

export function isHigherTimeframe(candidate: Timeframe, primary: Timeframe): boolean {
  return timeframeRank(candidate) > timeframeRank(primary);
}

export function isLowerTimeframe(candidate: Timeframe, primary: Timeframe): boolean {
  return timeframeRank(candidate) < timeframeRank(primary);
}
