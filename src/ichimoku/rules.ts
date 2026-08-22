import type { IchimokuCandle, IchimokuResult, RuleState } from "./types";
import { currentCloud } from "./calculator";
import { crossedDown, crossedUp, displacedSeries } from "./coordinates";

export interface RuleResult { readonly ruleId: string; readonly state: RuleState; readonly direction: "BULLISH" | "BEARISH" | "NEUTRAL"; readonly strength: number; readonly evidence: readonly string[]; }
export function evaluateRules(candles: readonly IchimokuCandle[], result: IchimokuResult): RuleResult[] {
  if (candles.length === 0) return [];
  const index = candles.length - 1; const candle = candles[index]!; const series = displacedSeries(result);
  const tkUp = crossedUp(series.tenkan, series.kijun, index); const tkDown = crossedDown(series.tenkan, series.kijun, index);
  const cloud = currentCloud(result, index); const above = cloud ? candle.close > cloud.upper : undefined; const below = cloud ? candle.close < cloud.lower : undefined;
  return [
    { ruleId: "TK_CROSS_UP", state: tkUp, direction: "BULLISH", strength: tkUp === "TRUE" ? 1 : 0, evidence: ["Tenkan/Kijun displaced-coordinate comparison"] },
    { ruleId: "TK_CROSS_DOWN", state: tkDown, direction: "BEARISH", strength: tkDown === "TRUE" ? 1 : 0, evidence: ["Tenkan/Kijun displaced-coordinate comparison"] },
    { ruleId: "PRICE_ABOVE_KUMO", state: above === undefined ? "UNDEFINED" : above ? "TRUE" : "FALSE", direction: "BULLISH", strength: above ? 1 : 0, evidence: ["Close versus current Kumo upper"] },
    { ruleId: "PRICE_BELOW_KUMO", state: below === undefined ? "UNDEFINED" : below ? "TRUE" : "FALSE", direction: "BEARISH", strength: below ? 1 : 0, evidence: ["Close versus current Kumo lower"] },
  ];
}
