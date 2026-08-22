import { stableNumber } from "./math.js";
import { crossesRespectedGap, type GapEvent } from "./gaps.js";
import type {
  AnchorPoint,
  TrendlineEngineProfile,
  TrendlineGeometry,
} from "./types.js";

export function linePriceAt(line: TrendlineGeometry, index: number): number {
  return line.intercept + line.slopePerBar * index;
}

export function buildCandidateGeometries(
  anchors: readonly AnchorPoint[],
  gaps: readonly GapEvent[],
  profile: TrendlineEngineProfile,
): TrendlineGeometry[] {
  const candidates: TrendlineGeometry[] = [];
  for (let a = 0; a < anchors.length; a += 1) {
    const first = anchors[a]!;
    for (let b = a + 1; b < anchors.length; b += 1) {
      const second = anchors[b]!;
      if (first.side !== second.side) continue;
      const spacing = second.index - first.index;
      if (spacing < profile.reaction.hlLength) continue;
      if (profile.gap.islands === "RESPECT" && crossesRespectedGap(first.index, second.index, gaps)) continue;
      const slopePerBar = (second.price - first.price) / spacing;
      const intercept = first.price - slopePerBar * first.index;
      const id = `${first.side}:${first.index}:${second.index}:${first.price}:${second.price}`;
      candidates.push({
        id,
        side: first.side,
        anchorA: first,
        anchorB: second,
        slopePerBar,
        intercept,
        sourcePairs: [[first.index, second.index]],
      });
    }
  }
  return dedupeGeometries(candidates, profile.geometry.dedupePriceEpsilon);
}

export function dedupeGeometries(
  lines: readonly TrendlineGeometry[],
  epsilon: number,
): TrendlineGeometry[] {
  const map = new Map<string, TrendlineGeometry>();
  for (const line of lines) {
    const key = [
      line.side,
      stableNumber(line.slopePerBar, epsilon),
      stableNumber(line.intercept, epsilon),
    ].join("|");
    const existing = map.get(key);
    if (!existing) {
      map.set(key, { ...line, sourcePairs: [...line.sourcePairs] });
      continue;
    }
    existing.sourcePairs.push(...line.sourcePairs);
    if (line.anchorA.index < existing.anchorA.index) existing.anchorA = line.anchorA;
    if (line.anchorB.index > existing.anchorB.index) existing.anchorB = line.anchorB;
    existing.id = `${existing.side}:g:${key}`;
  }
  return [...map.values()];
}

export function applyCandidateCap(
  lines: readonly TrendlineGeometry[],
  profile: TrendlineEngineProfile,
): TrendlineGeometry[] {
  if (lines.length <= profile.candidateCap.maxLines) return [...lines];
  return [...lines]
    .sort((a, b) => {
      if (a.anchorB.index !== b.anchorB.index) return b.anchorB.index - a.anchorB.index;
      const aSpan = a.anchorB.index - a.anchorA.index;
      const bSpan = b.anchorB.index - b.anchorA.index;
      if (aSpan !== bSpan) return bSpan - aSpan;
      return a.id.localeCompare(b.id);
    })
    .slice(0, profile.candidateCap.maxLines);
}
