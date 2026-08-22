import type { Bias, IchimokuAnalysisSnapshot, Timeframe, TimeframeContextRow } from "../types.js";

function relation(primary: Bias, other: Bias): TimeframeContextRow["relationshipToPrimary"] {
  if (primary === "NEUTRAL" || other === "NEUTRAL") return "NEUTRAL";
  return primary === other ? "ALIGNED" : "CONFLICTING";
}

export function buildTimeframeContext(
  primaryTimeframe: Timeframe,
  primaryBias: Bias,
  snapshots: Map<Timeframe, IchimokuAnalysisSnapshot>,
  asOfCloseTime: number,
): TimeframeContextRow[] {
  return [...snapshots.entries()]
    .filter(
      ([timeframe, snapshot]) =>
        timeframe !== primaryTimeframe && snapshot.candleCloseTime <= asOfCloseTime,
    )
    .map(([timeframe, snapshot]) => ({
      timeframe,
      regime: snapshot.regime,
      bias: snapshot.bias,
      confidenceScore: snapshot.confidenceScore,
      lastClosedCandleTime: snapshot.candleCloseTime,
      relationshipToPrimary: relation(primaryBias, snapshot.bias),
    }));
}
