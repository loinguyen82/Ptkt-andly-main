import type { IchimokuResult, RuleState } from "./types";

export interface DisplacedSeries { readonly id: string; readonly raw: readonly (number | undefined)[]; readonly plotOffset: number; readonly firstValidRawIndex: number; }
export function valueAtCoordinate(series: DisplacedSeries, coordinate: number): number | undefined {
  const rawIndex = coordinate - series.plotOffset;
  return rawIndex < series.firstValidRawIndex ? undefined : series.raw[rawIndex];
}
export function latestCommonCoordinate(marketIndex: number, series: readonly DisplacedSeries[]) {
  return marketIndex + Math.min(0, ...series.map((item) => item.plotOffset));
}
export function crossedUp(a: DisplacedSeries, b: DisplacedSeries, marketIndex: number): RuleState {
  const x = latestCommonCoordinate(marketIndex, [a, b]);
  const a0 = valueAtCoordinate(a, x); const b0 = valueAtCoordinate(b, x);
  const a1 = valueAtCoordinate(a, x - 1); const b1 = valueAtCoordinate(b, x - 1);
  if ([a0, b0, a1, b1].some((value) => value === undefined)) return "UNDEFINED";
  return a0! > b0! && a1! <= b1! ? "TRUE" : "FALSE";
}
export function crossedDown(a: DisplacedSeries, b: DisplacedSeries, marketIndex: number): RuleState {
  const x = latestCommonCoordinate(marketIndex, [a, b]);
  const a0 = valueAtCoordinate(a, x); const b0 = valueAtCoordinate(b, x);
  const a1 = valueAtCoordinate(a, x - 1); const b1 = valueAtCoordinate(b, x - 1);
  if ([a0, b0, a1, b1].some((value) => value === undefined)) return "UNDEFINED";
  return a0! < b0! && a1! >= b1! ? "TRUE" : "FALSE";
}
export function displacedSeries(result: IchimokuResult) {
  return { tenkan: { id: "tenkan", raw: result.tenkan, plotOffset: 0, firstValidRawIndex: result.params.tenkanLength - 1 }, kijun: { id: "kijun", raw: result.kijun, plotOffset: 0, firstValidRawIndex: result.params.kijunLength - 1 }, spanA: { id: "senkou-a", raw: result.senkouA, plotOffset: result.params.displacement, firstValidRawIndex: result.params.kijunLength - 1 }, spanB: { id: "senkou-b", raw: result.senkouB, plotOffset: result.params.displacement, firstValidRawIndex: result.params.senkouBLength - 1 }, chikou: { id: "chikou", raw: result.chikou, plotOffset: -result.params.displacement, firstValidRawIndex: 0 } } as const;
}
