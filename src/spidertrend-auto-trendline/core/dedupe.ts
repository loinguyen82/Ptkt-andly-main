import type { Trendline } from "../types.js";
import { linePriceAt } from "./geometry.js";

function localPriceVelocity(line: Trendline, index: number): number {
  if (line.geometry.scaleMode === "LINEAR") return line.geometry.slope;
  // A logarithmic slope is expressed in log(price) per bar, so it cannot be
  // compared to a linear tick size. Convert it into the raw price movement at
  // the comparison bar; otherwise materially different log lines can collapse
  // into one merely because their numeric log slopes are both small.
  const current = linePriceAt(line.geometry, index);
  const next = linePriceAt(line.geometry, index + 1);
  return next - current;
}

export function dedupeLines(lines: readonly Trendline[], currentIndex: number, tickSize: number, minimumPriceGap = tickSize * 2): Trendline[] {
  const ranked = [...lines].sort((a, b) =>
    b.nomination.bestPercentile - a.nomination.bestPercentile ||
    a.features.violations - b.features.violations ||
    b.features.hits - a.features.hits ||
    a.id.localeCompare(b.id)
  );
  const kept: Trendline[] = [];
  for (const line of ranked) {
    const duplicate = kept.some(other => {
      if (other.geometry.side !== line.geometry.side || other.geometry.scaleMode !== line.geometry.scaleMode) return false;
      const p1 = linePriceAt(line.geometry, currentIndex);
      const p2 = linePriceAt(other.geometry, currentIndex);
      const velocity = localPriceVelocity(line, currentIndex);
      const otherVelocity = localPriceVelocity(other, currentIndex);
      const slopeScale = Math.max(Math.abs(velocity), Math.abs(otherVelocity), tickSize);
      const slopeRel = Math.abs(velocity - otherVelocity) / slopeScale;
      return Math.abs(p1 - p2) <= minimumPriceGap && slopeRel <= 0.02;
    });
    if (!duplicate) kept.push(line);
  }
  return kept;
}
