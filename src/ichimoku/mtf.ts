import type { IchimokuAnalysisSnapshot } from "./types";
export interface TimeframeContextRow { readonly timeframe: string; readonly snapshot: IchimokuAnalysisSnapshot; readonly relationshipToPrimary: "ALIGNED" | "CONFLICTING" | "NEUTRAL"; }
export function buildTimeframeContext(primary: IchimokuAnalysisSnapshot, others: readonly IchimokuAnalysisSnapshot[]): TimeframeContextRow[] {
  const uniqueOthers = others.filter((snapshot, index) =>
    snapshot.timeframe !== primary.timeframe &&
    others.findIndex(candidate => candidate.timeframe === snapshot.timeframe) === index,
  );
  return [primary, ...uniqueOthers].map((snapshot, index) => ({
    timeframe: snapshot.timeframe,
    snapshot,
    relationshipToPrimary: index === 0
      ? "ALIGNED"
      : snapshot.bias === "NEUTRAL" || primary.bias === "NEUTRAL"
        ? "NEUTRAL"
        : snapshot.bias === primary.bias
          ? "ALIGNED"
          : "CONFLICTING",
  }));
}
