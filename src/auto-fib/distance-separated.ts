import { lowerSource, upperSource } from "./price-source";
import type { Candle, PriceInput, StructuralPoint, StructuralProfile } from "./types";

/**
 * Configurable baseline structural detector. A point becomes available only
 * after its right-side distance window has closed, preventing look-ahead.
 */
export function detectDistanceSeparated({ candles, input, profileVersion, profile }: { candles: readonly Candle[]; input: PriceInput; profileVersion: string; profile: StructuralProfile }): StructuralPoint[] {
  const distance = Math.max(1, profile.candleDistance);
  const result: StructuralPoint[] = [];
  for (let index = distance; index + distance < candles.length; index += 1) {
    const range = candles.slice(index - distance, index + distance + 1);
    const candle = candles[index];
    const upper = upperSource(candle, input);
    const lower = lowerSource(candle, input);
    if (upper === Math.max(...range.map((entry) => upperSource(entry, input)))) {
      result.push({ index, time: candle.time, price: upper, kind: "high", source: input, confirmedAtIndex: index + distance, profileVersion });
    }
    if (lower === Math.min(...range.map((entry) => lowerSource(entry, input)))) {
      result.push({ index, time: candle.time, price: lower, kind: "low", source: input, confirmedAtIndex: index + distance, profileVersion });
    }
  }
  return result.sort((a, b) => a.index - b.index || (a.kind === "low" ? -1 : 1));
}

function detectWindowExtremes({ candles, input, profileVersion, left, right }: {
  candles: readonly Candle[];
  input: PriceInput;
  profileVersion: string;
  left: number;
  right: number;
}): StructuralPoint[] {
  const result: StructuralPoint[] = [];
  for (let index = left; index + right < candles.length; index += 1) {
    const range = candles.slice(index - left, index + right + 1);
    const candle = candles[index];
    const upper = upperSource(candle, input);
    const lower = lowerSource(candle, input);
    if (range.every((entry) => upper >= upperSource(entry, input))) {
      result.push({ index, time: candle.time, price: upper, kind: "high", source: input, confirmedAtIndex: index + right, profileVersion });
    }
    if (range.every((entry) => lower <= lowerSource(entry, input))) {
      result.push({ index, time: candle.time, price: lower, kind: "low", source: input, confirmedAtIndex: index + right, profileVersion });
    }
  }
  return result.sort((a, b) => a.index - b.index || (a.kind === "low" ? -1 : 1));
}

function detectCausalRunningExtremes({ candles, input, profileVersion, lookback }: {
  candles: readonly Candle[];
  input: PriceInput;
  profileVersion: string;
  lookback: number;
}): StructuralPoint[] {
  const result: StructuralPoint[] = [];
  for (let index = lookback; index < candles.length; index += 1) {
    const history = candles.slice(index - lookback, index);
    const candle = candles[index];
    const upper = upperSource(candle, input);
    const lower = lowerSource(candle, input);
    if (history.every((entry) => upper > upperSource(entry, input))) {
      result.push({ index, time: candle.time, price: upper, kind: "high", source: input, confirmedAtIndex: index, profileVersion });
    }
    if (history.every((entry) => lower < lowerSource(entry, input))) {
      result.push({ index, time: candle.time, price: lower, kind: "low", source: input, confirmedAtIndex: index, profileVersion });
    }
  }
  return result.sort((a, b) => a.index - b.index || (a.kind === "low" ? -1 : 1));
}

/** Dispatches every method exposed by StructuralProfile instead of silently using one detector. */
export function detectStructuralPoints(args: { candles: readonly Candle[]; input: PriceInput; profileVersion: string; profile: StructuralProfile }): StructuralPoint[] {
  const { profile } = args;
  if (profile.method === "distance-separated-extremes") return detectDistanceSeparated(args);
  if (profile.method === "window-extremes") {
    return detectWindowExtremes({
      ...args,
      left: profile.leftWindow ?? profile.candleDistance,
      right: profile.rightWindow ?? profile.candleDistance,
    });
  }
  if (profile.method === "causal-running-extremes") {
    return detectCausalRunningExtremes({ ...args, lookback: profile.leftWindow ?? profile.candleDistance });
  }
  const hierarchyLevel = Math.max(1, profile.hierarchyLevel ?? 1);
  return detectWindowExtremes({
    ...args,
    left: profile.candleDistance * hierarchyLevel,
    right: profile.candleDistance * hierarchyLevel,
  });
}
