import type { Bias, IchimokuFeatures, MarketRegime, RuleResult } from "../types.js";

export interface RegimeResult {
  regime: MarketRegime;
  bias: Bias;
  bullishScore: number;
  bearishScore: number;
}

export function classifyMarketRegime(
  features: IchimokuFeatures,
  rules: RuleResult[],
): RegimeResult {
  let bullish = 0;
  let bearish = 0;

  for (const rule of rules) {
    if (rule.direction === "BULLISH") bullish += rule.strength / 10;
    if (rule.direction === "BEARISH") bearish += rule.strength / 10;
  }

  const cloudDistance = Math.abs(features.distanceToCloudAtr);
  if (features.pricePosition === "ABOVE_KUMO" && cloudDistance > 0.05) bullish += 8;
  if (features.pricePosition === "BELOW_KUMO" && cloudDistance > 0.05) bearish += 8;
  if (features.tenkanVsKijun === "ABOVE") bullish += 4;
  if (features.tenkanVsKijun === "BELOW") bearish += 4;
  if (features.futureCloudPolarity === "BULLISH") bullish += 5;
  if (features.futureCloudPolarity === "BEARISH") bearish += 5;
  if (features.kijunSlope > 0.05) bullish += 4;
  if (features.kijunSlope < -0.05) bearish += 4;
  // Clearance thấp chỉ có nghĩa là Chikou đang bị cản, không tự động là bearish.
  // Chỉ dùng clearance như modifier theo đúng regime giá hiện tại.
  if (features.chikouClearanceScore >= 70 && features.pricePosition === "ABOVE_KUMO") bullish += 4;
  if (features.chikouClearanceScore <= 30 && features.pricePosition === "BELOW_KUMO") bearish += 4;

  const diff = bullish - bearish;
  const bias: Bias = diff > 4 ? "BULLISH" : diff < -4 ? "BEARISH" : "NEUTRAL";

  const nearCloudEdge =
    (features.pricePosition === "ABOVE_KUMO" || features.pricePosition === "BELOW_KUMO") &&
    cloudDistance <= 0.05;

  if (features.pricePosition === "INSIDE_KUMO" || nearCloudEdge) {
    return {
      regime: Math.abs(diff) <= 5 ? "NEUTRAL_RANGE" : "TRANSITION",
      bias: Math.abs(diff) <= 4 ? "NEUTRAL" : bias,
      bullishScore: bullish,
      bearishScore: bearish,
    };
  }

  if (bias === "BULLISH") {
    const pullback = features.pricePosition === "ABOVE_KUMO" && features.distanceToKijunAtr <= 0.35 && features.distanceToKijunAtr >= -0.15;
    if (pullback) return { regime: "BULL_PULLBACK", bias, bullishScore: bullish, bearishScore: bearish };
    return {
      regime: diff >= 18 && features.kijunSlope > 0 ? "STRONG_BULL" : "WEAK_BULL",
      bias,
      bullishScore: bullish,
      bearishScore: bearish,
    };
  }

  if (bias === "BEARISH") {
    const pullback = features.pricePosition === "BELOW_KUMO" && features.distanceToKijunAtr >= -0.35 && features.distanceToKijunAtr <= 0.15;
    if (pullback) return { regime: "BEAR_PULLBACK", bias, bullishScore: bullish, bearishScore: bearish };
    return {
      regime: diff <= -18 && features.kijunSlope < 0 ? "STRONG_BEAR" : "WEAK_BEAR",
      bias,
      bullishScore: bullish,
      bearishScore: bearish,
    };
  }

  return {
    regime: Math.abs(diff) <= 3 ? "NEUTRAL_RANGE" : "TRANSITION",
    bias,
    bullishScore: bullish,
    bearishScore: bearish,
  };
}
