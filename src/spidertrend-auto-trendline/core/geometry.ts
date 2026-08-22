import type { PairDistancePolicy, PriceScaleMode, ReactionPoint, TrendlineGeometry } from "../types.js";

export interface ReactionPair { a: ReactionPoint; b: ReactionPoint; }

export function generatePairs(points: readonly ReactionPoint[], minimumDistance: number, policy: PairDistancePolicy): ReactionPair[] {
  const out: ReactionPair[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i]!;
      const b = points[j]!;
      if (a.side !== b.side || a.segmentId !== b.segmentId || b.index <= a.index) continue;
      const eligible = policy === "INDEX_DELTA_GTE_N"
        ? b.index - a.index >= minimumDistance
        : b.index - a.index - 1 >= minimumDistance;
      if (eligible) out.push({ a, b });
    }
  }
  return out;
}

export function buildGeometry(pair: ReactionPair, scaleMode: PriceScaleMode): TrendlineGeometry | null {
  const dx = pair.b.index - pair.a.index;
  if (dx <= 0) return null;
  if (scaleMode === "LOG") {
    if (pair.a.price <= 0 || pair.b.price <= 0) return null;
    const y1 = Math.log(pair.a.price);
    const y2 = Math.log(pair.b.price);
    const slope = (y2 - y1) / dx;
    const intercept = y1 - slope * pair.a.index;
    return { id: `${pair.a.id}|${pair.b.id}|LOG`, side: pair.a.side, anchorA: pair.a, anchorB: pair.b, scaleMode, slope, intercept };
  }
  const slope = (pair.b.price - pair.a.price) / dx;
  const intercept = pair.a.price - slope * pair.a.index;
  return { id: `${pair.a.id}|${pair.b.id}|LINEAR`, side: pair.a.side, anchorA: pair.a, anchorB: pair.b, scaleMode, slope, intercept };
}

export function linePriceAt(line: TrendlineGeometry, index: number): number {
  const y = line.intercept + line.slope * index;
  return line.scaleMode === "LOG" ? Math.exp(y) : y;
}
