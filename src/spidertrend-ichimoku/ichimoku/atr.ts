import type { Candle, NumberSeries } from "../types.js";

export function calculateTrueRange(candles: Candle[]): number[] {
  return candles.map((candle, index) => {
    if (index === 0) return candle.high - candle.low;
    const previousClose = candles[index - 1]!.close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  });
}

export function calculateWilderAtr(candles: Candle[], length = 14): NumberSeries {
  if (!Number.isInteger(length) || length <= 0) throw new Error("ATR length must be positive");
  const tr = calculateTrueRange(candles);
  const atr: NumberSeries = new Array(candles.length).fill(undefined);
  if (candles.length < length) return atr;

  let seed = 0;
  for (let i = 0; i < length; i += 1) seed += tr[i]!;
  atr[length - 1] = seed / length;

  for (let i = length; i < tr.length; i += 1) {
    atr[i] = ((atr[i - 1]! * (length - 1)) + tr[i]!) / length;
  }
  return atr;
}
