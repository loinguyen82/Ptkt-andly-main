import type { IchimokuFeatures, Bias, MarketRegime } from "./types";
export function classifyRegime(features: IchimokuFeatures): { bias: Bias; regime: MarketRegime; confidence: number } {
  if (features.pricePosition === "ABOVE_KUMO" && features.tenkanVsKijun === "ABOVE" && features.futureCloudPolarity === "BULLISH") return { bias: "BULLISH", regime: "STRONG_BULL", confidence: 75 };
  if (features.pricePosition === "BELOW_KUMO" && features.tenkanVsKijun === "BELOW" && features.futureCloudPolarity === "BEARISH") return { bias: "BEARISH", regime: "STRONG_BEAR", confidence: 75 };
  if (features.pricePosition === "ABOVE_KUMO") return { bias: "BULLISH", regime: "WEAK_BULL", confidence: 58 };
  if (features.pricePosition === "BELOW_KUMO") return { bias: "BEARISH", regime: "WEAK_BEAR", confidence: 58 };
  return { bias: "NEUTRAL", regime: "TRANSITION", confidence: 40 };
}
