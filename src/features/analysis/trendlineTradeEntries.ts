import type { Trendline } from "@/spidertrend-auto-trendline";

export interface TrendlineTradeEntry {
  price: number;
  type: "LONG" | "SHORT";
  score: number;
}

function projectedPrice(line: Trendline, currentIndex: number): number {
  const { geometry } = line;
  const value = geometry.slope * currentIndex + geometry.intercept;
  return geometry.scaleMode === "LINEAR" ? value : Math.exp(value);
}

/**
 * A trendline's construction side describes its historical pivots, not a
 * perpetual trade instruction. Only publish a pending buy below the live
 * price and a pending sell above it; crossed lines remain visible as geometry
 * but are no longer mislabeled as actionable entries.
 */
export function selectTrendlineTradeEntries(
  lines: readonly Trendline[],
  currentIndex: number,
  currentPrice: number | undefined,
  minimumScore: number,
): TrendlineTradeEntry[] {
  if (!Number.isFinite(currentPrice) || currentPrice! <= 0) return [];

  return lines.flatMap((line): TrendlineTradeEntry[] => {
    const price = projectedPrice(line, currentIndex);
    const score = line.score?.totalScore ?? 0;
    if (!line.features.tradeEligible || score < minimumScore || !Number.isFinite(price) || price <= 0) return [];

    const type = line.geometry.side === "LOWER" ? "LONG" : "SHORT";
    const onCorrectSide = type === "LONG" ? price < currentPrice! : price > currentPrice!;
    return onCorrectSide ? [{ price, type, score }] : [];
  });
}
