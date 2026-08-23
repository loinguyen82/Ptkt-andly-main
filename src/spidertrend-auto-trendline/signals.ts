import { DEFAULT_SIGNAL_SETTINGS } from "./config.js";
import type { Candle, SignalSettings, TradeSignal, Trendline } from "./types.js";
import { equalAtTick } from "./core/features.js";
import { linePriceAt } from "./core/geometry.js";
import { calculateWilderAtr } from "./core/atr.js";

function crossedLine(previous: Candle, current: Candle, line: Trendline, previousIndex: number, currentIndex: number): boolean {
  const previousPrice = linePriceAt(line.geometry, previousIndex);
  const currentPrice = linePriceAt(line.geometry, currentIndex);
  return line.geometry.side === "UPPER"
    ? previous.close <= previousPrice && current.close > currentPrice
    : previous.close >= previousPrice && current.close < currentPrice;
}

function confirmedLineBreak(
  beforeCross: Candle,
  crossCandle: Candle,
  confirmationCandle: Candle,
  line: Trendline,
  beforeCrossIndex: number,
  crossIndex: number,
  confirmationIndex: number,
): boolean {
  if (!crossedLine(beforeCross, crossCandle, line, beforeCrossIndex, crossIndex)) return false;
  const confirmationPrice = linePriceAt(line.geometry, confirmationIndex);
  // A close exactly on the line does not confirm a break. The second closed
  // candle must remain beyond the line, matching core violation semantics.
  return line.geometry.side === "UPPER"
    ? confirmationCandle.close > confirmationPrice
    : confirmationCandle.close < confirmationPrice;
}

function opposingTargets(lines: readonly Trendline[], direction: "LONG" | "SHORT", price: number, index: number, minimumGap = 0): { line: Trendline; price: number }[] {
  const sorted = lines.map(line => ({ line, price: linePriceAt(line.geometry, index) }))
    // A two-anchor construction candidate is useful for chart exploration,
    // but it is not a confirmed support/resistance level and must never be
    // used as the profit target of an actionable trade signal.
    .filter(x => x.line.features.tradeEligible)
    .filter(x => direction === "LONG" ? x.line.geometry.side === "UPPER" && x.price > price : x.line.geometry.side === "LOWER" && x.price < price)
    .sort((a, b) => direction === "LONG" ? a.price - b.price : b.price - a.price);
  return sorted.filter((candidate, candidateIndex) => sorted.slice(0, candidateIndex).every((kept) => Math.abs(kept.price - candidate.price) > minimumGap));
}

function rr(entry: number, stop: number, target: number): number {
  const risk = Math.abs(entry - stop);
  return risk > 0 ? Math.abs(target - entry) / risk : 0;
}

export function generateTradeSignals(args: {
  symbol: string;
  timeframe: string;
  candles: readonly Candle[];
  lines: readonly Trendline[];
  tickSize: number;
  settings?: Partial<SignalSettings>;
}): TradeSignal[] {
  const settings = { ...DEFAULT_SIGNAL_SETTINGS, ...args.settings };
  if (!Number.isFinite(args.tickSize) || args.tickSize <= 0) throw new Error("Signal tickSize must be positive and finite");
  if (!Number.isFinite(settings.minimumRiskReward) || settings.minimumRiskReward < 0
    || !Number.isFinite(settings.stopBufferTicks) || settings.stopBufferTicks < 0
    || !Number.isFinite(settings.targetAtrBand) || settings.targetAtrBand < 0) {
    throw new Error("Signal risk, stop, and target settings must be non-negative and finite");
  }
  const candles = args.candles.filter(c => c.closed);
  if (candles.length < 3) return [];
  const i = candles.length - 1;
  const prev = i - 1;
  const prePrev = i - 2;
  const entryIndicative = candles[i]!.close;
  const atr = calculateWilderAtr(candles, 14).at(-1);
  const targetGap = Number.isFinite(atr) ? atr! * settings.targetAtrBand : 0;
  const out: TradeSignal[] = [];
  for (const line of args.lines) {
    if (!line.features.tradeEligible) continue;
    const sourcePPrev = linePriceAt(line.geometry, prev);
    const sourcePI = linePriceAt(line.geometry, i);
    const targetsLong = opposingTargets(args.lines, "LONG", entryIndicative, i, targetGap);
    const targetsShort = opposingTargets(args.lines, "SHORT", entryIndicative, i, targetGap);

    if (settings.enableBounceSignals && line.geometry.side === "LOWER") {
      const touched = equalAtTick(candles[prev]!.low, sourcePPrev, args.tickSize, 0);
      const confirmed = candles[prev]!.close >= sourcePPrev && candles[i]!.close > sourcePI && candles[i]!.close > candles[prev]!.close;
      if (touched && confirmed && targetsLong[0]) {
        const stop = Math.min(candles[prev]!.low, sourcePI) - settings.stopBufferTicks * args.tickSize;
        const target1 = targetsLong[0].price;
        const riskReward = rr(entryIndicative, stop, target1);
        if (riskReward >= settings.minimumRiskReward) out.push({
          id: `${args.symbol}:${args.timeframe}:LONG_BOUNCE:${line.id}:${candles[i]!.time}`,
          symbol: args.symbol, timeframe: args.timeframe, type: "LONG_BOUNCE", sourceLineId: line.id,
          generatedAt: candles[i]!.time, executionAt: "NEXT_CANDLE_OPEN", indicativeEntryPrice: entryIndicative,
          stopPrice: stop, target1, target2: targetsLong[1]?.price, target3: targetsLong[2]?.price, dynamicTargetLineId: targetsLong[0].line.id,
          riskReward, confidence: Math.min(1, 0.35 * Math.min(line.features.hits / 6, 1) + 0.3 / (1 + line.features.violations) + 0.35 * Math.min(riskReward / 3, 1)),
          status: "PENDING_NEXT_OPEN"
        });
      }
    }

    if (settings.enableBounceSignals && line.geometry.side === "UPPER") {
      const touched = equalAtTick(candles[prev]!.high, sourcePPrev, args.tickSize, 0);
      const confirmed = candles[prev]!.close <= sourcePPrev && candles[i]!.close < sourcePI && candles[i]!.close < candles[prev]!.close;
      if (touched && confirmed && targetsShort[0]) {
        const stop = Math.max(candles[prev]!.high, sourcePI) + settings.stopBufferTicks * args.tickSize;
        const target1 = targetsShort[0].price;
        const riskReward = rr(entryIndicative, stop, target1);
        if (riskReward >= settings.minimumRiskReward) out.push({
          id: `${args.symbol}:${args.timeframe}:SHORT_BOUNCE:${line.id}:${candles[i]!.time}`,
          symbol: args.symbol, timeframe: args.timeframe, type: "SHORT_BOUNCE", sourceLineId: line.id,
          generatedAt: candles[i]!.time, executionAt: "NEXT_CANDLE_OPEN", indicativeEntryPrice: entryIndicative,
          stopPrice: stop, target1, target2: targetsShort[1]?.price, target3: targetsShort[2]?.price, dynamicTargetLineId: targetsShort[0].line.id,
          riskReward, confidence: Math.min(1, 0.35 * Math.min(line.features.hits / 6, 1) + 0.3 / (1 + line.features.violations) + 0.35 * Math.min(riskReward / 3, 1)),
          status: "PENDING_NEXT_OPEN"
        });
      }
    }

    if (settings.enableBreakoutSignals
      && line.geometry.side === "UPPER"
      && confirmedLineBreak(candles[prePrev]!, candles[prev]!, candles[i]!, line, prePrev, prev, i)
      && targetsLong[0]) {
      const stop = Math.min(candles[i]!.low, sourcePI) - settings.stopBufferTicks * args.tickSize;
      const target1 = targetsLong[0].price;
      const riskReward = rr(entryIndicative, stop, target1);
      if (riskReward >= settings.minimumRiskReward) out.push({
        id: `${args.symbol}:${args.timeframe}:LONG_BREAKOUT:${line.id}:${candles[i]!.time}`,
        symbol: args.symbol, timeframe: args.timeframe, type: "LONG_BREAKOUT", sourceLineId: line.id,
        generatedAt: candles[i]!.time, executionAt: "NEXT_CANDLE_OPEN", indicativeEntryPrice: entryIndicative,
        stopPrice: stop, target1, target2: targetsLong[1]?.price, target3: targetsLong[2]?.price, dynamicTargetLineId: targetsLong[0].line.id,
        riskReward, confidence: Math.min(1, 0.4 * Math.min(line.features.hits / 6, 1) + 0.25 / (1 + line.features.violations) + 0.35 * Math.min(riskReward / 3, 1)),
        status: "PENDING_NEXT_OPEN"
      });
    }

    if (settings.enableBreakoutSignals
      && line.geometry.side === "LOWER"
      && confirmedLineBreak(candles[prePrev]!, candles[prev]!, candles[i]!, line, prePrev, prev, i)
      && targetsShort[0]) {
      const stop = Math.max(candles[i]!.high, sourcePI) + settings.stopBufferTicks * args.tickSize;
      const target1 = targetsShort[0].price;
      const riskReward = rr(entryIndicative, stop, target1);
      if (riskReward >= settings.minimumRiskReward) out.push({
        id: `${args.symbol}:${args.timeframe}:SHORT_BREAKDOWN:${line.id}:${candles[i]!.time}`,
        symbol: args.symbol, timeframe: args.timeframe, type: "SHORT_BREAKDOWN", sourceLineId: line.id,
        generatedAt: candles[i]!.time, executionAt: "NEXT_CANDLE_OPEN", indicativeEntryPrice: entryIndicative,
        stopPrice: stop, target1, target2: targetsShort[1]?.price, target3: targetsShort[2]?.price, dynamicTargetLineId: targetsShort[0].line.id,
        riskReward, confidence: Math.min(1, 0.4 * Math.min(line.features.hits / 6, 1) + 0.25 / (1 + line.features.violations) + 0.35 * Math.min(riskReward / 3, 1)),
        status: "PENDING_NEXT_OPEN"
      });
    }
  }
  return out;
}
