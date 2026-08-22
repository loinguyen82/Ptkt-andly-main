import type { MaybeNumber, NumberSeries } from "../types.js";

export const EPSILON = 1e-12;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function safeDivide(numerator: number, denominator: number, fallback = 0): number {
  return Math.abs(denominator) <= EPSILON ? fallback : numerator / denominator;
}

export function midpoint(a: number, b: number): number {
  return (a + b) / 2;
}

export function lastDefined(series: NumberSeries, startIndex = series.length - 1): MaybeNumber {
  for (let i = Math.min(startIndex, series.length - 1); i >= 0; i -= 1) {
    const value = series[i];
    if (value !== undefined && Number.isFinite(value)) return value;
  }
  return undefined;
}

export function percentChange(from: number, to: number): number {
  return safeDivide(to - from, from) * 100;
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function standardDeviation(values: number[]): number {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function approximatelyEqual(a: number, b: number, tolerance = EPSILON): boolean {
  return Math.abs(a - b) <= tolerance;
}

export function definedPair(a: MaybeNumber, b: MaybeNumber): [number, number] | undefined {
  if (a === undefined || b === undefined) return undefined;
  return [a, b];
}

export function minDefined(values: MaybeNumber[]): MaybeNumber {
  const defined = values.filter((v): v is number => v !== undefined);
  return defined.length ? Math.min(...defined) : undefined;
}

export function maxDefined(values: MaybeNumber[]): MaybeNumber {
  const defined = values.filter((v): v is number => v !== undefined);
  return defined.length ? Math.max(...defined) : undefined;
}
