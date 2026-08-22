import type { PivotLevels } from "./types";

/**
 * Classic/Floor Pivot Points. Full precision — no intermediate rounding.
 * Formatting for display belongs in the renderer, not here.
 */
export function calculateClassicDailyPivot(
  high: number,
  low: number,
  close: number,
): PivotLevels {
  if (![high, low, close].every(Number.isFinite)) {
    throw new Error("Pivot input contains a non-finite value");
  }

  if (high < low) {
    throw new Error("Pivot input high must be greater than or equal to low");
  }

  const p = (high + low + close) / 3;
  const range = high - low;

  const r1 = 2 * p - low;
  const s1 = 2 * p - high;

  return {
    p,
    r1,
    r2: p + range,
    r3: r1 + range,
    s1,
    s2: p - range,
    s3: s1 - range,
  };
}
