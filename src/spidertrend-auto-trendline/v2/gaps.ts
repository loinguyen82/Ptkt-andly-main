import { resolveBarValues } from "./adapters.js";
import type { Candle, TrendlineEngineProfile } from "./types.js";

export interface GapEvent {
  index: number;
  direction: "UP" | "DOWN";
  size: number;
  threshold: number;
}

export function detectGaps(
  candles: readonly Candle[],
  atr: readonly number[],
  profile: TrendlineEngineProfile,
): GapEvent[] {
  if (profile.gap.islands === "IGNORE") return [];
  const events: GapEvent[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const previous = candles[i - 1]!;
    const current = candles[i]!;
    // Islands belong to the same selected price domain as reactions and
    // touches. A BODY analysis must not be split (or joined) by wick-only
    // ranges that are outside the O/C values used to build its anchors.
    const previousBar = resolveBarValues(previous, profile.chartType, profile.drawingInput);
    const currentBar = resolveBarValues(current, profile.chartType, profile.drawingInput);
    // A gap must be compared with volatility known before the new island bar;
    // atr[i] already contains the gap and would inflate its own threshold.
    const referenceAtr = atr[i - 1];
    if (!Number.isFinite(referenceAtr)) continue;
    const threshold = referenceAtr * profile.gap.atrFactor;
    if (currentBar.lower > previousBar.upper) {
      const size = currentBar.lower - previousBar.upper;
      if (size > threshold) events.push({ index: i, direction: "UP", size, threshold });
    } else if (currentBar.upper < previousBar.lower) {
      const size = previousBar.lower - currentBar.upper;
      if (size > threshold) events.push({ index: i, direction: "DOWN", size, threshold });
    }
  }
  return events;
}

export function crossesRespectedGap(startIndex: number, endIndex: number, gaps: readonly GapEvent[]): boolean {
  return gaps.some(gap => gap.index > startIndex && gap.index <= endIndex);
}
