import type { Candle } from "../types.js";

export function calculateWilderAtr(candles: readonly Candle[], length = 14): number[] {
  const result = new Array<number>(candles.length).fill(Number.NaN);
  if (candles.length === 0 || length <= 0 || candles.length < length) return result;
  const tr = candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prevClose = candles[i - 1]!.close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
  let seed = 0;
  for (let i = 0; i < length; i++) seed += tr[i]!;
  result[length - 1] = seed / length;
  for (let i = length; i < candles.length; i++) {
    result[i] = ((result[i - 1]! * (length - 1)) + tr[i]!) / length;
  }
  return result;
}
