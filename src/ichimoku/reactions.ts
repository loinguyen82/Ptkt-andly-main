import type { IchimokuCandle, IchimokuComponent, IchimokuReactionHighlight, IchimokuResult, ReactionType } from "./types";
import { currentCloud } from "./calculator";

export interface ReactionConfig { readonly touchTicks: number; readonly touchPercentFactor: number; readonly breakTicks: number; }
const DEFAULT: ReactionConfig = { touchTicks: 2, touchPercentFactor: 0.0002, breakTicks: 2 };
export function detectReactions(candles: readonly IchimokuCandle[], result: IchimokuResult, tickSize: number, config: ReactionConfig = DEFAULT): IchimokuReactionHighlight[] {
  if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("tickSize must be positive");
  if ([config.touchTicks, config.touchPercentFactor, config.breakTicks].some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error("Reaction tolerances must be non-negative");
  }
  const output: IchimokuReactionHighlight[] = [];
  candles.forEach((candle, index) => {
    const tolerance = Math.max(tickSize * config.touchTicks, candle.close * config.touchPercentFactor);
    const lines: Array<[IchimokuComponent, number | undefined]> = [["TENKAN", result.tenkan[index]], ["KIJUN", result.kijun[index]]];
    const cloud = currentCloud(result, index);
    if (cloud) lines.push(["KUMO_UPPER", cloud.upper], ["KUMO_LOWER", cloud.lower]);
    for (const [component, value] of lines) {
      if (value === undefined) continue;
      const touched = candle.low <= value + tolerance && candle.high >= value - tolerance;
      if (!touched) continue;
      const bullish = candle.close > value && candle.close >= candle.open;
      const bearish = candle.close < value && candle.close <= candle.open;
      const event: ReactionType = bullish ? "BOUNCE" : bearish ? "REJECTION" : "TOUCH";
      output.push({ id: `${component}-${index}-${event}`, component, event, candleIndex: index, chartCoordinate: index, segmentStartIndex: Math.max(0, index - 2), segmentEndIndex: Math.min(candles.length - 1, index + 2), price: value, strength: bullish || bearish ? 1 : 0.5, confirmed: true });
    }

    if (index > 0) {
      const previousCandle = candles[index - 1]!;
      const previousCloud = currentCloud(result, index - 1);
      const previousLines = new Map<IchimokuComponent, number | undefined>([
        ["TENKAN", result.tenkan[index - 1]],
        ["KIJUN", result.kijun[index - 1]],
        ["KUMO_UPPER", previousCloud?.upper],
        ["KUMO_LOWER", previousCloud?.lower],
      ]);
      const breakTolerance = tickSize * config.breakTicks;
      for (const [component, value] of lines) {
        const previousValue = previousLines.get(component);
        if (value === undefined || previousValue === undefined) continue;
        const brokeUp = previousCandle.close <= previousValue && candle.close > value + breakTolerance;
        const brokeDown = previousCandle.close >= previousValue && candle.close < value - breakTolerance;
        if (!brokeUp && !brokeDown) continue;
        output.push({
          id: `${component}-${index}-BREAK`,
          component,
          event: "BREAK",
          candleIndex: index,
          chartCoordinate: index,
          segmentStartIndex: Math.max(0, index - 2),
          segmentEndIndex: Math.min(candles.length - 1, index + 2),
          price: value,
          strength: 1,
          confirmed: true,
        });
      }
    }
  });
  return output;
}
