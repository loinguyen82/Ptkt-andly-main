import { resolveBarValues } from "./adapters.js";
import type {
  AnchorPoint,
  Candle,
  ReactionFlags,
  TrendlineEngineProfile,
  TruthWindow,
} from "./types.js";

function strictHighest(values: readonly number[], index: number, radius: number): boolean {
  const value = values[index];
  if (value === undefined) return false;
  for (let j = index - radius; j <= index + radius; j += 1) {
    if (j === index) continue;
    const other = values[j];
    if (other === undefined || value <= other) return false;
  }
  return true;
}

function strictLowest(values: readonly number[], index: number, radius: number): boolean {
  const value = values[index];
  if (value === undefined) return false;
  for (let j = index - radius; j <= index + radius; j += 1) {
    if (j === index) continue;
    const other = values[j];
    if (other === undefined || value >= other) return false;
  }
  return true;
}

export function detectReactionFlags(
  candles: readonly Candle[],
  window: TruthWindow,
  profile: TrendlineEngineProfile,
): ReactionFlags {
  const upper = candles.map(c => resolveBarValues(c, profile.chartType, profile.drawingInput).upper);
  const lower = candles.map(c => resolveBarValues(c, profile.chartType, profile.drawingInput).lower);
  const length = candles.length;
  const highN = new Array<boolean>(length).fill(false);
  const lowN = new Array<boolean>(length).fill(false);
  const high2N = new Array<boolean>(length).fill(false);
  const low2N = new Array<boolean>(length).fill(false);
  const n = profile.reaction.hlLength;

  for (let i = window.startIndex; i <= window.endIndex; i += 1) {
    if (i - n >= window.startIndex && i + n <= window.endIndex) {
      highN[i] = strictHighest(upper, i, n);
      lowN[i] = strictLowest(lower, i, n);
    }
    if (i - 2 * n >= window.startIndex && i + 2 * n <= window.endIndex) {
      high2N[i] = strictHighest(upper, i, 2 * n);
      low2N[i] = strictLowest(lower, i, 2 * n);
    }
    if (high2N[i] && !highN[i]) throw new Error("Invariant violated: high2N must be a subset of highN");
    if (low2N[i] && !lowN[i]) throw new Error("Invariant violated: low2N must be a subset of lowN");
  }

  return { highN, lowN, high2N, low2N };
}

export function buildAnchors(
  candles: readonly Candle[],
  flags: ReactionFlags,
  window: TruthWindow,
  profile: TrendlineEngineProfile,
): AnchorPoint[] {
  const anchors: AnchorPoint[] = [];
  for (let i = window.startIndex; i <= window.endIndex; i += 1) {
    const resolved = resolveBarValues(candles[i]!, profile.chartType, profile.drawingInput);
    if (flags.highN[i]) {
      anchors.push({
        index: i,
        time: candles[i]!.time,
        price: resolved.upper,
        side: "RESISTANCE",
        isPointN: true,
        isPoint2N: Boolean(flags.high2N[i]),
      });
    }
    if (flags.lowN[i]) {
      anchors.push({
        index: i,
        time: candles[i]!.time,
        price: resolved.lower,
        side: "SUPPORT",
        isPointN: true,
        isPoint2N: Boolean(flags.low2N[i]),
      });
    }
  }
  return anchors;
}
