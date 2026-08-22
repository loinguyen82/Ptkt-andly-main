import type { Candle, GapPolicy } from "../types.js";

export interface CandleSegment { id: number; startIndex: number; endIndex: number; }

export function detectSegments(
  candles: readonly Candle[],
  atr: readonly number[],
  factor: number,
  policy: GapPolicy
): CandleSegment[] {
  if (candles.length === 0) return [];
  if (policy === "IGNORE") return [{ id: 0, startIndex: 0, endIndex: candles.length - 1 }];
  const segments: CandleSegment[] = [];
  let startIndex = 0;
  let id = 0;
  for (let i = 1; i < candles.length; i++) {
    const ref = atr[i - 1];
    if (!Number.isFinite(ref)) continue;
    const previous = candles[i - 1]!;
    const current = candles[i]!;
    // A price-action island is a true non-overlapping bar gap. Comparing the
    // next open with the previous close falsely splits ordinary volatile
    // candles whose ranges overlap, and therefore suppresses valid anchors.
    const gap = current.low > previous.high
      ? current.low - previous.high
      : previous.low > current.high
        ? previous.low - current.high
        : 0;
    if (gap > ref! * factor) {
      segments.push({ id: id++, startIndex, endIndex: i - 1 });
      startIndex = i;
    }
  }
  segments.push({ id, startIndex, endIndex: candles.length - 1 });
  return segments;
}
