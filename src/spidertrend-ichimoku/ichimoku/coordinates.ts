import type { DisplacedSeries, MaybeNumber } from "../types.js";

export function latestCommonCoordinate(
  marketIndex: number,
  series: DisplacedSeries[],
): number {
  return marketIndex + Math.min(0, ...series.map(item => item.plotOffset));
}

export function valueAtCoordinate(
  series: DisplacedSeries,
  coordinate: number,
  latestKnownRawIndex?: number,
): MaybeNumber {
  const rawIndex = coordinate - series.plotOffset;
  if (rawIndex < series.firstValidRawIndex || rawIndex < 0 || rawIndex >= series.raw.length) return undefined;
  if (latestKnownRawIndex !== undefined && rawIndex > latestKnownRawIndex) return undefined;
  return series.raw[rawIndex];
}

export function compareAtLatestCommonCoordinate(
  a: DisplacedSeries,
  b: DisplacedSeries,
  marketIndex: number,
): -1 | 0 | 1 | undefined {
  const coordinate = latestCommonCoordinate(marketIndex, [a, b]);
  const av = valueAtCoordinate(a, coordinate, marketIndex);
  const bv = valueAtCoordinate(b, coordinate, marketIndex);
  if (av === undefined || bv === undefined) return undefined;
  if (av > bv) return 1;
  if (av < bv) return -1;
  return 0;
}

export function crossedUp(
  a: DisplacedSeries,
  b: DisplacedSeries,
  marketIndex: number,
): boolean | undefined {
  const x = latestCommonCoordinate(marketIndex, [a, b]);
  const a0 = valueAtCoordinate(a, x, marketIndex);
  const b0 = valueAtCoordinate(b, x, marketIndex);
  const a1 = valueAtCoordinate(a, x - 1, marketIndex - 1);
  const b1 = valueAtCoordinate(b, x - 1, marketIndex - 1);
  if (a0 === undefined || b0 === undefined || a1 === undefined || b1 === undefined) return undefined;
  return a0 > b0 && a1 <= b1;
}

export function crossedDown(
  a: DisplacedSeries,
  b: DisplacedSeries,
  marketIndex: number,
): boolean | undefined {
  const x = latestCommonCoordinate(marketIndex, [a, b]);
  const a0 = valueAtCoordinate(a, x, marketIndex);
  const b0 = valueAtCoordinate(b, x, marketIndex);
  const a1 = valueAtCoordinate(a, x - 1, marketIndex - 1);
  const b1 = valueAtCoordinate(b, x - 1, marketIndex - 1);
  if (a0 === undefined || b0 === undefined || a1 === undefined || b1 === undefined) return undefined;
  return a0 < b0 && a1 >= b1;
}
