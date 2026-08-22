import type { IchimokuCandle, IchimokuParams, IchimokuResult } from "./types";
export const DEFAULT_ICHIMOKU_PARAMS: IchimokuParams = { tenkanLength: 9, kijunLength: 26, displacement: 26, senkouBLength: 52 };
function validateParams(params: IchimokuParams) {
  for (const [name, value] of [["tenkanLength", params.tenkanLength], ["kijunLength", params.kijunLength], ["senkouBLength", params.senkouBLength]] as const) {
    if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  }
  if (!Number.isInteger(params.displacement) || params.displacement < 0) throw new Error("displacement must be a non-negative integer");
}
function midpoint(candles: readonly IchimokuCandle[], index: number, length: number) { if (index < length - 1) return undefined; const window = candles.slice(index - length + 1, index + 1); return (Math.max(...window.map((c) => c.high)) + Math.min(...window.map((c) => c.low))) / 2; }
export function calculateIchimoku(candles: readonly IchimokuCandle[], params: IchimokuParams = DEFAULT_ICHIMOKU_PARAMS): IchimokuResult {
  validateParams(params);
  const tenkan = candles.map((_, index) => midpoint(candles, index, params.tenkanLength));
  const kijun = candles.map((_, index) => midpoint(candles, index, params.kijunLength));
  const senkouA = candles.map((_, index) => tenkan[index] === undefined || kijun[index] === undefined ? undefined : (tenkan[index]! + kijun[index]!) / 2);
  const senkouB = candles.map((_, index) => midpoint(candles, index, params.senkouBLength));
  return { params, tenkan, kijun, senkouA, senkouB, chikou: candles.map((c) => c.close) };
}
export function currentCloud(result: IchimokuResult, marketIndex: number) { const rawIndex = marketIndex - result.params.displacement; const a = result.senkouA[rawIndex]; const b = result.senkouB[rawIndex]; return a === undefined || b === undefined ? undefined : { a, b, upper: Math.max(a, b), lower: Math.min(a, b) }; }
export function futureCloud(result: IchimokuResult, marketIndex: number) { const a = result.senkouA[marketIndex]; const b = result.senkouB[marketIndex]; return a === undefined || b === undefined ? undefined : { a, b, upper: Math.max(a, b), lower: Math.min(a, b) }; }
export function chikouCloud(result: IchimokuResult, marketIndex: number) { return currentCloud(result, marketIndex - result.params.displacement); }
