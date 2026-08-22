import type { Candle, MaybeNumber, NumberSeries } from "../types.js";

export function rollingHighest(values: number[], length: number): NumberSeries {
  if (!Number.isInteger(length) || length <= 0) throw new Error("length must be a positive integer");
  const output: NumberSeries = new Array(values.length).fill(undefined);
  const deque: number[] = [];

  for (let i = 0; i < values.length; i += 1) {
    while (deque.length > 0 && deque[0]! <= i - length) deque.shift();
    while (deque.length > 0 && values[deque[deque.length - 1]!]! <= values[i]!) deque.pop();
    deque.push(i);
    if (i >= length - 1) output[i] = values[deque[0]!]!;
  }
  return output;
}

export function rollingLowest(values: number[], length: number): NumberSeries {
  if (!Number.isInteger(length) || length <= 0) throw new Error("length must be a positive integer");
  const output: NumberSeries = new Array(values.length).fill(undefined);
  const deque: number[] = [];

  for (let i = 0; i < values.length; i += 1) {
    while (deque.length > 0 && deque[0]! <= i - length) deque.shift();
    while (deque.length > 0 && values[deque[deque.length - 1]!]! >= values[i]!) deque.pop();
    deque.push(i);
    if (i >= length - 1) output[i] = values[deque[0]!]!;
  }
  return output;
}

export function shiftSeries(series: NumberSeries, plotOffset: number, outputLength = series.length): NumberSeries {
  const output: NumberSeries = new Array(outputLength).fill(undefined);
  for (let rawIndex = 0; rawIndex < series.length; rawIndex += 1) {
    const value = series[rawIndex];
    if (value === undefined) continue;
    const plotIndex = rawIndex + plotOffset;
    if (plotIndex >= 0 && plotIndex < output.length) output[plotIndex] = value;
  }
  return output;
}

export function countMissingCandles(candles: Candle[], expectedIntervalMs: number): number {
  let missing = 0;
  for (let i = 1; i < candles.length; i += 1) {
    const delta = candles[i]!.openTime - candles[i - 1]!.openTime;
    if (delta > expectedIntervalMs) missing += Math.max(0, Math.round(delta / expectedIntervalMs) - 1);
  }
  return missing;
}

export function countDuplicateCandles(candles: Candle[]): number {
  const seen = new Set<number>();
  let duplicates = 0;
  for (const candle of candles) {
    if (seen.has(candle.openTime)) duplicates += 1;
    seen.add(candle.openTime);
  }
  return duplicates;
}

export function valueAt(series: NumberSeries, index: number): MaybeNumber {
  if (index < 0 || index >= series.length) return undefined;
  return series[index];
}
