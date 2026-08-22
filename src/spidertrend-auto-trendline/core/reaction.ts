import type { Candle, ReactionPoint, ReactionTiePolicy } from "../types.js";
import type { CandleSegment } from "./segments.js";

function extremeWithTiePolicy(
  values: readonly number[], center: number, start: number, end: number,
  mode: "HIGH" | "LOW", tiePolicy: ReactionTiePolicy
): boolean {
  const target = values[center]!;
  let best = target;
  for (let i = start; i <= end; i++) {
    if (mode === "HIGH") best = Math.max(best, values[i]!);
    else best = Math.min(best, values[i]!);
  }
  if (target !== best) return false;
  const equalIndices: number[] = [];
  for (let i = start; i <= end; i++) if (values[i] === target) equalIndices.push(i);
  if (tiePolicy === "STRICT") return equalIndices.length === 1;
  if (tiePolicy === "ALL_EQUAL") return true;
  if (tiePolicy === "FIRST") return equalIndices[0] === center;
  return equalIndices[equalIndices.length - 1] === center;
}

export function detectReactionPoints(
  candles: readonly Candle[],
  segments: readonly CandleSegment[],
  leftBars: number,
  rightBars: number,
  tiePolicy: ReactionTiePolicy
): ReactionPoint[] {
  const highs = candles.map(c => c.high);
  const lows = candles.map(c => c.low);
  const out: ReactionPoint[] = [];
  for (const segment of segments) {
    const start = segment.startIndex + leftBars;
    const end = segment.endIndex - rightBars;
    for (let i = start; i <= end; i++) {
      const wStart = i - leftBars;
      const wEnd = i + rightBars;
      if (extremeWithTiePolicy(highs, i, wStart, wEnd, "HIGH", tiePolicy)) {
        out.push({ id: `H:${candles[i]!.time}`, index: i, time: candles[i]!.time, price: candles[i]!.high, side: "UPPER", segmentId: segment.id, confirmedAtIndex: i + rightBars });
      }
      if (extremeWithTiePolicy(lows, i, wStart, wEnd, "LOW", tiePolicy)) {
        out.push({ id: `L:${candles[i]!.time}`, index: i, time: candles[i]!.time, price: candles[i]!.low, side: "LOWER", segmentId: segment.id, confirmedAtIndex: i + rightBars });
      }
    }
  }
  return out.sort((a, b) => a.index - b.index || a.side.localeCompare(b.side));
}
