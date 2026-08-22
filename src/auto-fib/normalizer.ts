import { lowerSource, upperSource } from "./price-source";
import type { Candle, FibAnchor, MoveInterval, NormalizedMove, PriceInput } from "./types";

export function normalizeMoveInterval({ candles, interval, input, completedAtIndex }: { candles: readonly Candle[]; interval: MoveInterval; input: PriceInput; completedAtIndex: number }): NormalizedMove | null {
  const endLimit = interval.rangeEndIndex;
  if (
    interval.rangeStartIndex < 0
    || endLimit >= candles.length
    || completedAtIndex < 0
    || completedAtIndex >= candles.length
    || interval.rangeEndIndex < interval.structuralEndIndex
    || interval.rangeEndIndex > completedAtIndex
    || interval.rangeStartIndex >= endLimit
    || completedAtIndex < interval.structuralEndIndex
  ) return null;
  const make = (index: number, kind: "high" | "low", price: number): FibAnchor => ({ index, time: candles[index].time, kind, price, confirmedAtIndex: completedAtIndex });
  if (interval.direction === "bullish") {
    let low = interval.rangeStartIndex;
    for (let index = interval.rangeStartIndex; index <= endLimit; index += 1) if (lowerSource(candles[index], input) < lowerSource(candles[low], input)) low = index;
    let high = low;
    for (let index = low; index <= endLimit; index += 1) if (upperSource(candles[index], input) > upperSource(candles[high], input)) high = index;
    if (low >= high) return null;
    return { interval: { ...interval, completedAtIndex }, start: make(low, "low", lowerSource(candles[low], input)), end: make(high, "high", upperSource(candles[high], input)), direction: "bullish" };
  }
  let high = interval.rangeStartIndex;
  for (let index = interval.rangeStartIndex; index <= endLimit; index += 1) if (upperSource(candles[index], input) > upperSource(candles[high], input)) high = index;
  let low = high;
  for (let index = high; index <= endLimit; index += 1) if (lowerSource(candles[index], input) < lowerSource(candles[low], input)) low = index;
  if (high >= low) return null;
  return { interval: { ...interval, completedAtIndex }, start: make(high, "high", upperSource(candles[high], input)), end: make(low, "low", lowerSource(candles[low], input)), direction: "bearish" };
}
