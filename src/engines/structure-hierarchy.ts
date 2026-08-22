import { buildSnapshot } from "@/core/fingerprint";
import { confirmedCandles, type AnalysisContext, type Candle, type EngineSnapshot, type PriceZone } from "@/core/types";

export type StructureDirection = "BULLISH" | "BEARISH" | "RANGE" | "TRANSITION";
export interface StructurePivot { id: string; kind: "HIGH" | "LOW"; price: number; index: number; confirmedAtIndex: number; confirmedAtCloseTime: number; }
export type StructureEventType = "BOS_CONFIRMED" | "CHOCH_CONFIRMED";
export type StructureEventState = "AWAITING_RETEST" | "RETEST_CONFIRMED" | "RETEST_FAILED" | "CONTINUATION_CONFIRMED";
export interface StructureEvent { id: string; type: StructureEventType; direction: "BULLISH" | "BEARISH"; state: StructureEventState; level: PriceZone; breakCloseTime: number; retestCloseTime?: number; }
export interface StructureSnapshot { direction: StructureDirection; pivots: readonly StructurePivot[]; protectedLevel?: PriceZone; latestEvent?: StructureEventType; latestEventState?: StructureEventState; events: readonly StructureEvent[]; }

export function analyzeStructure(context: AnalysisContext, window = 3): EngineSnapshot<StructureSnapshot> {
  if (!Number.isInteger(window) || window <= 0) throw new Error("Structure window must be a positive integer");
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const pivots: StructurePivot[] = [];
  for (let index = window; index < candles.length - window; index += 1) {
    const current = candles[index]; const prior = candles.slice(index - window, index); const after = candles.slice(index + 1, index + window + 1);
    if (prior.every((bar) => current.high > bar.high) && after.every((bar) => current.high >= bar.high)) pivots.push({ id: `high:${current.openTime}`, kind: "HIGH", price: current.high, index, confirmedAtIndex: index + window, confirmedAtCloseTime: candles[index + window].closeTime });
    if (prior.every((bar) => current.low < bar.low) && after.every((bar) => current.low <= bar.low)) pivots.push({ id: `low:${current.openTime}`, kind: "LOW", price: current.low, index, confirmedAtIndex: index + window, confirmedAtCloseTime: candles[index + window].closeTime });
  }
  const highs = pivots.filter((pivot) => pivot.kind === "HIGH").slice(-2); const lows = pivots.filter((pivot) => pivot.kind === "LOW").slice(-2);
  const direction = highs.length === 2 && lows.length === 2 ? highs[1].price > highs[0].price && lows[1].price > lows[0].price ? "BULLISH" : highs[1].price < highs[0].price && lows[1].price < lows[0].price ? "BEARISH" : "RANGE" : "TRANSITION";
  const protectedPivot = direction === "BULLISH" ? lows.at(-1) : direction === "BEARISH" ? highs.at(-1) : undefined;
  const events = deriveStructureEvents(candles, pivots, direction);
  const latest = events.at(-1);
  return buildSnapshot({ engineId: "STRUCTURE_HIERARCHY", engineVersion: "2.1.0", candles, asOfCloseTime: context.asOfCloseTime, config: { window }, payload: { direction, pivots, protectedLevel: protectedPivot && { low: protectedPivot.price, high: protectedPivot.price }, latestEvent: latest?.type, latestEventState: latest?.state, events } });
}

function directionAtPivot(pivots: readonly StructurePivot[], pivot: StructurePivot): StructureDirection {
  const prior = pivots.filter((candidate) => candidate.index <= pivot.index);
  const highs = prior.filter((candidate) => candidate.kind === "HIGH").slice(-2); const lows = prior.filter((candidate) => candidate.kind === "LOW").slice(-2);
  if (highs.length < 2 || lows.length < 2) return "TRANSITION";
  if (highs[1].price > highs[0].price && lows[1].price > lows[0].price) return "BULLISH";
  if (highs[1].price < highs[0].price && lows[1].price < lows[0].price) return "BEARISH";
  return "RANGE";
}

function deriveStructureEvents(candles: readonly Candle[], pivots: readonly StructurePivot[], _direction: StructureDirection): readonly StructureEvent[] {
  const events: StructureEvent[] = [];
  for (const pivot of pivots) {
    const after = candles.slice(pivot.confirmedAtIndex + 1);
    const breakIndex = after.findIndex((candle) => pivot.kind === "HIGH" ? candle.close > pivot.price : candle.close < pivot.price);
    if (breakIndex < 0) continue;
    const brokenAt = pivot.confirmedAtIndex + 1 + breakIndex; const breakCandle = candles[brokenAt];
    const eventDirection = pivot.kind === "HIGH" ? "BULLISH" : "BEARISH";
    const priorDirection = directionAtPivot(pivots, pivot);
    const type: StructureEventType = priorDirection !== "TRANSITION" && priorDirection !== "RANGE" && ((priorDirection === "BULLISH" && eventDirection === "BEARISH") || (priorDirection === "BEARISH" && eventDirection === "BULLISH")) ? "CHOCH_CONFIRMED" : "BOS_CONFIRMED";
    const later = candles.slice(brokenAt + 1); const retest = later.find((candle) => candle.low <= pivot.price && candle.high >= pivot.price);
    const continuation = retest && later.slice(later.indexOf(retest) + 1).find((candle) => eventDirection === "BULLISH" ? candle.close > breakCandle.close : candle.close < breakCandle.close);
    const failed = retest && (eventDirection === "BULLISH" ? retest.close < pivot.price : retest.close > pivot.price);
    const state: StructureEventState = continuation ? "CONTINUATION_CONFIRMED" : failed ? "RETEST_FAILED" : retest ? "RETEST_CONFIRMED" : "AWAITING_RETEST";
    events.push({ id: `${type}:${pivot.id}:${breakCandle.closeTime}`, type, direction: eventDirection, state, level: { low: pivot.price, high: pivot.price }, breakCloseTime: breakCandle.closeTime, retestCloseTime: retest?.closeTime });
  }
  return events.sort((a, b) => a.breakCloseTime - b.breakCloseTime);
}

export interface HorizontalZone {
  id: string;
  zone: PriceZone;
  side: "SUPPORT" | "RESISTANCE";
  touches: number;
  strength: number;
  formationCloseTime: number;
}

export function analyzeHorizontalZones(
  context: AnalysisContext,
  structure: StructureSnapshot,
  tolerance = Math.max(context.tickSize * 5, 0),
): EngineSnapshot<readonly HorizontalZone[]> {
  if (!Number.isFinite(tolerance) || tolerance < 0) throw new Error("Zone tolerance must be non-negative and finite");
  const pivots = structure.pivots.filter(
    (pivot) => pivot.confirmedAtCloseTime <= context.asOfCloseTime,
  );
  const groups: HorizontalZone[] = [];
  for (const pivot of pivots) {
    const matchIndex = groups.findIndex(
      (group) =>
        Math.abs((group.zone.low + group.zone.high) / 2 - pivot.price) <= tolerance,
    );
    if (matchIndex >= 0) {
      const match = groups[matchIndex];
      groups[matchIndex] = {
        ...match,
        zone: {
          low: Math.min(match.zone.low, pivot.price),
          high: Math.max(match.zone.high, pivot.price),
        },
        touches: match.touches + 1,
        strength: Math.min(1, match.strength + 0.12),
        formationCloseTime: Math.max(
          match.formationCloseTime,
          pivot.confirmedAtCloseTime,
        ),
      };
    } else {
      groups.push({
        id: "zone:" + pivot.kind + ":" + pivot.id,
        zone: { low: pivot.price, high: pivot.price },
        side: pivot.kind === "LOW" ? "SUPPORT" : "RESISTANCE",
        touches: 1,
        strength: 0.35,
        formationCloseTime: pivot.confirmedAtCloseTime,
      });
    }
  }
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  return buildSnapshot({
    engineId: "HORIZONTAL_ZONES",
    engineVersion: "2.2.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: { tolerance },
    payload: groups,
  });
}
export type VolatilityState = "TREND_UP" | "TREND_DOWN" | "RANGE" | "COMPRESSION" | "EXPANSION" | "UNCLEAR";
export function analyzeVolatilityRegime(context: AnalysisContext, period = 14): EngineSnapshot<{ state: VolatilityState; atr: number }> { if (!Number.isInteger(period) || period <= 0) throw new Error("Volatility period must be a positive integer"); const candles = confirmedCandles(context.candles, context.asOfCloseTime); const allRanges = candles.map((candle, index) => index ? Math.max(candle.high - candle.low, Math.abs(candle.high - candles[index - 1].close), Math.abs(candle.low - candles[index - 1].close)) : candle.high - candle.low); const ranges = allRanges.slice(-period); const atr = ranges.reduce((sum, value) => sum + value, 0) / Math.max(1, ranges.length); const priorRanges = allRanges.slice(-period * 2, -period); const priorAtr = priorRanges.reduce((sum, value) => sum + value, 0) / Math.max(1, priorRanges.length); const hasBaseline = priorRanges.length === period; const compressed = hasBaseline && priorAtr > 0 && atr <= priorAtr * 0.7; const expanded = hasBaseline && (priorAtr === 0 ? atr > 0 : atr >= priorAtr * 1.3); const movement = (candles.at(-1)?.close ?? 0) - (candles.at(-period)?.close ?? 0); const state: VolatilityState = ranges.length < period ? "UNCLEAR" : compressed ? "COMPRESSION" : expanded ? "EXPANSION" : Math.abs(movement) <= atr ? "RANGE" : movement > 0 ? "TREND_UP" : "TREND_DOWN"; return buildSnapshot({ engineId: "VOLATILITY_REGIME", engineVersion: "2.1.0", candles, asOfCloseTime: context.asOfCloseTime, config: { period }, payload: { state, atr } }); }
export function previousHighLow(context: AnalysisContext, periodMs: number): EngineSnapshot<{ high: number; low: number } | null> { if (!Number.isFinite(periodMs) || periodMs <= 0) throw new Error("Previous high/low periodMs must be positive and finite"); const candles = confirmedCandles(context.candles, context.asOfCloseTime); const currentPeriod = Math.floor(context.asOfCloseTime / periodMs); const prior = candles.filter((candle) => Math.floor(candle.closeTime / periodMs) === currentPeriod - 1); const payload = prior.length ? { high: Math.max(...prior.map((candle) => candle.high)), low: Math.min(...prior.map((candle) => candle.low)) } : null; return buildSnapshot({ engineId: "PREVIOUS_HIGH_LOW", engineVersion: "2.1.0", candles, asOfCloseTime: context.asOfCloseTime, config: { periodMs }, payload }); }

export type PreviousCalendarPeriod = "DAY" | "WEEK" | "MONTH";

function utcCalendarPeriodStart(timestamp: number, period: PreviousCalendarPeriod): number {
  const date = new Date(timestamp);
  if (!Number.isFinite(timestamp) || Number.isNaN(date.getTime())) throw new Error("Invalid previous-calendar cutoff");
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const dayOfMonth = date.getUTCDate();
  if (period === "DAY") return Date.UTC(year, month, dayOfMonth);
  if (period === "WEEK") {
    // Binance weekly Futures candles open on Monday at 00:00 UTC.
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    return Date.UTC(year, month, dayOfMonth - daysSinceMonday);
  }
  return Date.UTC(year, month, 1);
}

function previousUtcCalendarPeriodStart(currentStart: number, period: PreviousCalendarPeriod): number {
  if (period === "DAY") return currentStart - 24 * 60 * 60 * 1_000;
  if (period === "WEEK") return currentStart - 7 * 24 * 60 * 60 * 1_000;
  const current = new Date(currentStart);
  return Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 1, 1);
}

export function previousCalendarHighLow(
  context: AnalysisContext,
  period: PreviousCalendarPeriod,
): EngineSnapshot<{ high: number; low: number } | null> {
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const currentStart = utcCalendarPeriodStart(context.asOfCloseTime, period);
  const previousStart = previousUtcCalendarPeriodStart(currentStart, period);
  const prior = candles.filter(
    (candle) => candle.closeTime >= previousStart && candle.closeTime < currentStart,
  );
  const payload = prior.length
    ? {
      high: Math.max(...prior.map((candle) => candle.high)),
      low: Math.min(...prior.map((candle) => candle.low)),
    }
    : null;
  return buildSnapshot({
    engineId: "PREVIOUS_HIGH_LOW",
    engineVersion: "2.2.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: { calendarPeriod: period, previousStart, currentStart },
    payload,
  });
}
export function toCoreCandles(candles: readonly Candle[]): readonly Candle[] { return candles; }
