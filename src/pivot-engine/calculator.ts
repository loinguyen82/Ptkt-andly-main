import type { PivotLevels, PivotMethod } from "./types";

function validateHlc(high: number, low: number, close: number): void {
  if (![high, low, close].every(Number.isFinite)) {
    throw new Error("Pivot input contains a non-finite value");
  }
  if (high < low) {
    throw new Error("Pivot input high must be greater than or equal to low");
  }
}

/** Classic/Floor Pivot Points. Full precision — no intermediate rounding. */
export function calculateClassicDailyPivot(high: number, low: number, close: number): PivotLevels {
  validateHlc(high, low, close);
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

export function calculateFibonacciDailyPivot(high: number, low: number, close: number): PivotLevels {
  validateHlc(high, low, close);
  const p = (high + low + close) / 3;
  const range = high - low;
  return {
    p,
    r1: p + 0.382 * range,
    r2: p + 0.618 * range,
    r3: p + range,
    s1: p - 0.382 * range,
    s2: p - 0.618 * range,
    s3: p - range,
  };
}

/** Woodie close-weighted variant; all inputs come from the completed reference period. */
export function calculateWoodieDailyPivot(high: number, low: number, close: number): PivotLevels {
  validateHlc(high, low, close);
  const p = (high + low + 2 * close) / 4;
  const range = high - low;
  return {
    p,
    r1: 2 * p - low,
    r2: p + range,
    r3: high + 2 * (p - low),
    s1: 2 * p - high,
    s2: p - range,
    s3: low - 2 * (high - p),
  };
}

/**
 * TrendSpider's current Camarilla indicator documentation anchors resistance
 * to the previous High and support to the previous Low using 1/12, 1/6, 1/4
 * and 1/2 of the prior range. Keep this intentionally distinct from the
 * common Close +/- 1.1*range Camarilla variant.
 */
export function calculateCamarillaDailyPivot(high: number, low: number, close: number): PivotLevels {
  validateHlc(high, low, close);
  const range = high - low;
  return {
    p: (high + low + close) / 3,
    r1: high + range / 12,
    r2: high + range / 6,
    r3: high + range / 4,
    r4: high + range / 2,
    s1: low - range / 12,
    s2: low - range / 6,
    s3: low - range / 4,
    s4: low - range / 2,
  };
}

/** DeMark produces only P, R1 and S1 by definition. */
export function calculateDeMarkDailyPivot(open: number, high: number, low: number, close: number): PivotLevels {
  validateHlc(high, low, close);
  if (!Number.isFinite(open)) throw new Error("Pivot input contains a non-finite value");
  const x = close < open
    ? high + 2 * low + close
    : close > open
      ? 2 * high + low + close
      : high + low + 2 * close;
  return {
    p: x / 4,
    r1: x / 2 - low,
    s1: x / 2 - high,
  };
}

export function calculateDailyPivot(
  method: PivotMethod,
  open: number,
  high: number,
  low: number,
  close: number,
): PivotLevels {
  switch (method) {
    case "classic": return calculateClassicDailyPivot(high, low, close);
    case "fibonacci": return calculateFibonacciDailyPivot(high, low, close);
    case "woodie": return calculateWoodieDailyPivot(high, low, close);
    case "camarilla": return calculateCamarillaDailyPivot(high, low, close);
    case "demark": return calculateDeMarkDailyPivot(open, high, low, close);
  }
}
