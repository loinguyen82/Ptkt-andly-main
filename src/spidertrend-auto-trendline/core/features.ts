import type { Candle, EngineSettings, TrendlineFeatures, TrendlineGeometry, TrendlineTouch } from "../types.js";
import { linePriceAt } from "./geometry.js";

export function equalAtTick(a: number, b: number, tickSize: number, toleranceTicks = 0): boolean {
  if (!(tickSize > 0)) throw new Error("tickSize must be positive");
  const ta = Math.round(a / tickSize);
  const tb = Math.round(b / tickSize);
  return Math.abs(ta - tb) <= toleranceTicks;
}

function isTouch(c: Candle, linePrice: number, line: TrendlineGeometry, tickSize: number, toleranceTicks: number): boolean {
  const wick = line.side === "UPPER" ? c.high : c.low;
  return equalAtTick(wick, linePrice, tickSize, toleranceTicks);
}

function isViolation(
  candles: readonly Candle[],
  index: number,
  line: TrendlineGeometry,
): boolean {
  // A confirmed violation is one close crossing the line followed by the next
  // closed candle remaining strictly beyond it. This avoids penalizing a wick/
  // one-bar false break and matches the project's confirmed-break policy.
  // Equality with the line is never a violation.
  const previous = candles[index - 1];
  const current = candles[index];
  const next = candles[index + 1];
  if (!previous || !current || !next) return false;
  const previousLinePrice = linePriceAt(line, index - 1);
  const currentLinePrice = linePriceAt(line, index);
  const nextLinePrice = linePriceAt(line, index + 1);
  return line.side === "UPPER"
    ? previous.close <= previousLinePrice
      && current.close > currentLinePrice
      && next.close > nextLinePrice
    : previous.close >= previousLinePrice
      && current.close < currentLinePrice
      && next.close < nextLinePrice;
}

function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  return next === undefined ? sorted[base]! : sorted[base]! + rest * (next - sorted[base]!);
}

function localExtreme(candles: readonly Candle[], index: number, radius: number, mode: "HIGH" | "LOW"): boolean {
  const value = mode === "HIGH" ? candles[index]!.high : candles[index]!.low;
  for (let j = Math.max(0, index - radius); j <= Math.min(candles.length - 1, index + radius); j++) {
    if (j === index) continue;
    if (mode === "HIGH" && candles[j]!.high >= value) return false;
    if (mode === "LOW" && candles[j]!.low <= value) return false;
  }
  return true;
}

export function extractFeatures(
  candles: readonly Candle[],
  atr: readonly number[],
  line: TrendlineGeometry,
  tickSize: number,
  settings: EngineSettings
): TrendlineFeatures {
  const touches: TrendlineTouch[] = [];
  const deviations: number[] = [];
  let violations = 0;
  let bounceUp = 0;
  let bounceDown = 0;
  let peaksUp = 0;
  let peaksDown = 0;
  let pointsHigh = 0;
  let pointsLow = 0;
  let pointsHigh2x = 0;
  let pointsLow2x = 0;
  const r1 = Math.max(1, Math.floor(settings.pointsWindow / 2));
  const r2 = Math.max(1, settings.pointsWindow);
  for (let i = line.anchorA.index; i < candles.length; i++) {
    const projected = linePriceAt(line, i);
    if (!Number.isFinite(projected)) continue;
    const c = candles[i]!;
    const touch = isTouch(c, projected, line, tickSize, settings.touchTickTolerance);
    if (touch) {
      touches.push({ index: i, time: c.time, price: line.side === "UPPER" ? c.high : c.low, isAnchor: i === line.anchorA.index || i === line.anchorB.index });
      if (line.side === "UPPER") {
        if (localExtreme(candles, i, r1, "HIGH")) pointsHigh++;
        if (localExtreme(candles, i, r2, "HIGH")) pointsHigh2x++;
      } else {
        if (localExtreme(candles, i, r1, "LOW")) pointsLow++;
        if (localExtreme(candles, i, r2, "LOW")) pointsLow2x++;
      }
      if (i + 1 < candles.length) {
        const nextPrice = linePriceAt(line, i + 1);
        const nextTouch = isTouch(candles[i + 1]!, nextPrice, line, tickSize, settings.touchTickTolerance);
        if (!nextTouch) {
          if (line.side === "LOWER" && candles[i + 1]!.close > nextPrice) {
            bounceUp++;
            const amp = candles[i + 1]!.high - c.low;
            if (Number.isFinite(atr[i]) && amp > atr[i]! * settings.peakAtrMultiplier) peaksUp++;
          }
          if (line.side === "UPPER" && candles[i + 1]!.close < nextPrice) {
            bounceDown++;
            const amp = c.high - candles[i + 1]!.low;
            if (Number.isFinite(atr[i]) && amp > atr[i]! * settings.peakAtrMultiplier) peaksDown++;
          }
        }
      }
    }
    if (isViolation(candles, i, line)) violations++;
    const hl2 = (c.high + c.low) / 2;
    deviations.push(Math.abs(projected - hl2) / Math.max(Math.abs(hl2), Number.EPSILON));
  }
  const raw25 = quantile(deviations, 0.25);
  const raw50 = quantile(deviations, 0.50);
  const raw75 = quantile(deviations, 0.75);
  const lastIndex = candles.length - 1;
  const currentLinePrice = linePriceAt(line, lastIndex);
  const currentPrice = candles[lastIndex]!.close;
  const currentDistance = Math.abs(currentLinePrice - currentPrice);
  const currentAtr = atr[lastIndex];
  return {
    hits: touches.length,
    points: pointsHigh + pointsLow,
    points2x: pointsHigh2x + pointsLow2x,
    pointsHigh,
    pointsLow,
    pointsHigh2x,
    pointsLow2x,
    bounceUp,
    bounceDown,
    peaksUp,
    peaksDown,
    violations,
    length: Math.max(1, lastIndex - line.anchorA.index + 1),
    seriesLength: candles.length,
    priceDev25: 1 / (1 + raw25),
    priceDev50: 1 / (1 + raw50),
    priceDev75: 1 / (1 + raw75),
    rawPriceDev25: raw25,
    rawPriceDev50: raw50,
    rawPriceDev75: raw75,
    currentDistance,
    currentDistanceAtr: Number.isFinite(currentAtr) && currentAtr! > 0 ? currentDistance / currentAtr! : Number.POSITIVE_INFINITY,
    lastTouchIndex: touches.length ? touches[touches.length - 1]!.index : undefined,
    tradeEligible: touches.length >= settings.minimumTradeTouches,
    touches
  };
}
