import { chikouCloud, currentCloud, futureCloud } from "./calculator";
import type { IchimokuCandle, IchimokuFeatures, IchimokuResult } from "./types";
function polarity(a: number, b: number) { return a > b ? "BULLISH" as const : a < b ? "BEARISH" as const : "FLAT" as const; }
export function extractFeatures(candles: readonly IchimokuCandle[], result: IchimokuResult): IchimokuFeatures {
  if (candles.length === 0) throw new Error("Cannot extract features without candles");
  const index = candles.length - 1; const candle = candles[index]!; const current = currentCloud(result, index); const future = futureCloud(result, index); const chikou = chikouCloud(result, index); const tenkan = result.tenkan[index]; const kijun = result.kijun[index];
  const pricePosition = !current ? "UNDEFINED" : candle.close > current.upper ? "ABOVE_KUMO" : candle.close < current.lower ? "BELOW_KUMO" : "INSIDE_KUMO";
  const tenkanVsKijun = tenkan === undefined || kijun === undefined ? "UNDEFINED" : tenkan > kijun ? "ABOVE" : tenkan < kijun ? "BELOW" : "EQUAL";
  const prior = index > 0 ? result.tenkan[index - 1] : undefined;
  return { pricePosition, tenkanVsKijun, currentCloudPolarity: !current ? "UNDEFINED" : polarity(current.a, current.b), futureCloudPolarity: !future ? "UNDEFINED" : polarity(future.a, future.b), tenkanSlope: tenkan === undefined || prior === undefined ? undefined : tenkan - prior, kijunSlope: index && kijun !== undefined && result.kijun[index - 1] !== undefined ? kijun - result.kijun[index - 1]! : undefined, cloudThickness: current && Math.abs(current.a - current.b), chikouClearanceScore: chikou && candle.close > chikou.upper ? 75 : 0, chikouObstacleCount: chikou && candle.close > chikou.upper ? 0 : 1 };
}
