import type { Candle } from "./types.js";

export function trueRange(candles: readonly Candle[], index: number): number {
  const candle = candles[index];
  if (!candle) throw new Error(`Missing candle at ${index}`);
  if (index === 0) return candle.high - candle.low;
  const previous = candles[index - 1];
  if (!previous) return candle.high - candle.low;
  return Math.max(
    candle.high - candle.low,
    Math.abs(candle.high - previous.close),
    Math.abs(candle.low - previous.close),
  );
}

export function wilderAtr(candles: readonly Candle[], period: number): number[] {
  if (!Number.isInteger(period) || period <= 0) {
    throw new Error(`ATR period must be a positive integer, received ${period}`);
  }
  if (candles.length === 0) return [];

  const tr = candles.map((_, index) => trueRange(candles, index));
  const atr = new Array<number>(candles.length).fill(Number.NaN);
  const seedLength = Math.min(period, tr.length);
  let seed = 0;
  for (let i = 0; i < seedLength; i += 1) seed += tr[i] ?? 0;
  atr[seedLength - 1] = seed / seedLength;

  for (let i = seedLength; i < tr.length; i += 1) {
    const previous = atr[i - 1]!;
    if (!Number.isFinite(previous)) throw new Error("Invalid ATR seed");
    atr[i] = ((previous * (period - 1)) + (tr[i] ?? 0)) / period;
  }

  // Before a full seed exists, use the expanding mean so every bar has a value.
  let running = 0;
  for (let i = 0; i < seedLength - 1; i += 1) {
    running += tr[i] ?? 0;
    atr[i] = running / (i + 1);
  }
  return atr;
}
