import { buildSnapshot } from "@/core/fingerprint";
import { confirmedCandles, type AnalysisContext, type Candle, type EngineSnapshot } from "@/core/types";

export type AnchoredVwapAnchor =
  | { readonly type: "CUSTOM"; readonly closeTime: number }
  | { readonly type: "HIGHEST_HIGH"; readonly lookback: number }
  | { readonly type: "LOWEST_LOW"; readonly lookback: number }
  | { readonly type: "HIGHEST_VOLUME"; readonly lookback: number };

export interface AnchoredVwapPolicy {
  readonly anchor: AnchoredVwapAnchor;
  readonly bandMultipliers: readonly number[];
}

export interface AnchoredVwapPoint {
  readonly closeTime: number;
  readonly value: number;
  readonly standardDeviation: number;
  readonly upperBands: readonly number[];
  readonly lowerBands: readonly number[];
}

export interface AnchoredVwapSnapshot {
  readonly anchorType: AnchoredVwapAnchor["type"];
  readonly anchorCloseTime: number;
  readonly anchorIndex: number;
  readonly current: number;
  readonly standardDeviation: number;
  readonly distanceBps: number;
  readonly slopeBps: number;
  readonly upperBands: readonly number[];
  readonly lowerBands: readonly number[];
  readonly points: readonly AnchoredVwapPoint[];
}

function validateLookback(value: number): void {
  if (!Number.isInteger(value) || value <= 0) throw new Error("Anchored VWAP lookback must be a positive integer");
}

function validatePolicy(policy: AnchoredVwapPolicy): void {
  if (policy.anchor.type === "CUSTOM") {
    if (!Number.isFinite(policy.anchor.closeTime) || policy.anchor.closeTime <= 0) throw new Error("Anchored VWAP custom closeTime must be positive and finite");
  } else validateLookback(policy.anchor.lookback);
  if (policy.bandMultipliers.some((value) => !Number.isFinite(value) || value <= 0)) throw new Error("Anchored VWAP band multipliers must be positive and finite");
}

function typicalPrice(candle: Candle): number {
  return (candle.high + candle.low + candle.close) / 3;
}

function chooseAutoAnchor(candles: readonly Candle[], anchor: Exclude<AnchoredVwapAnchor, { type: "CUSTOM" }>): number {
  validateLookback(anchor.lookback);
  const start = Math.max(0, candles.length - anchor.lookback);
  let bestIndex = start;
  let bestValue = anchor.type === "LOWEST_LOW" ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  for (let index = start; index < candles.length; index += 1) {
    const candle = candles[index];
    const value = anchor.type === "HIGHEST_HIGH" ? candle.high : anchor.type === "LOWEST_LOW" ? candle.low : candle.volume;
    const better = anchor.type === "LOWEST_LOW" ? value < bestValue : value > bestValue;
    // Latest wins ties. This is deterministic and keeps automatic anchors focused on the most recent equal extreme.
    if (better || value === bestValue) {
      bestIndex = index;
      bestValue = value;
    }
  }
  return bestIndex;
}

/** Shared deterministic anchor resolver for anchored volume studies. */
export function resolveAnchoredCandleIndex(candles: readonly Candle[], anchor: AnchoredVwapAnchor): number {
  if (anchor.type !== "CUSTOM") return chooseAutoAnchor(candles, anchor);
  return candles.findIndex((candle) => candle.closeTime === anchor.closeTime);
}

function bands(value: number, standardDeviation: number, multipliers: readonly number[]): { upper: number[]; lower: number[] } {
  return {
    upper: multipliers.map((multiplier) => value + standardDeviation * multiplier),
    lower: multipliers.map((multiplier) => value - standardDeviation * multiplier),
  };
}

export function calculateAnchoredVwap(
  context: AnalysisContext,
  policy: AnchoredVwapPolicy,
): EngineSnapshot<AnchoredVwapSnapshot | null> {
  validatePolicy(policy);
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  if (candles.length === 0) {
    return buildSnapshot({
      engineId: "ANCHORED_VWAP",
      engineVersion: "1.0.0",
      candles,
      asOfCloseTime: context.asOfCloseTime,
      config: policy,
      payload: null,
    });
  }

  const anchorIndex = resolveAnchoredCandleIndex(candles, policy.anchor);
  if (anchorIndex < 0) {
    return buildSnapshot({
      engineId: "ANCHORED_VWAP",
      engineVersion: "1.0.0",
      candles,
      asOfCloseTime: context.asOfCloseTime,
      config: policy,
      payload: null,
    });
  }

  let cumulativeVolume = 0;
  let cumulativePriceVolume = 0;
  let cumulativeSquaredPriceVolume = 0;
  const points: AnchoredVwapPoint[] = [];

  for (let index = anchorIndex; index < candles.length; index += 1) {
    const candle = candles[index];
    const price = typicalPrice(candle);
    cumulativeVolume += candle.volume;
    cumulativePriceVolume += price * candle.volume;
    cumulativeSquaredPriceVolume += price * price * candle.volume;
    if (cumulativeVolume <= 0) continue;
    const value = cumulativePriceVolume / cumulativeVolume;
    const variance = Math.max(0, cumulativeSquaredPriceVolume / cumulativeVolume - value * value);
    const standardDeviation = Math.sqrt(variance);
    const currentBands = bands(value, standardDeviation, policy.bandMultipliers);
    points.push({
      closeTime: candle.closeTime,
      value,
      standardDeviation,
      upperBands: currentBands.upper,
      lowerBands: currentBands.lower,
    });
  }

  const currentPoint = points.at(-1);
  if (!currentPoint) {
    return buildSnapshot({
      engineId: "ANCHORED_VWAP",
      engineVersion: "1.0.0",
      candles,
      asOfCloseTime: context.asOfCloseTime,
      config: policy,
      payload: null,
    });
  }

  const previousPoint = points.at(-2);
  const latestClose = candles.at(-1)?.close ?? currentPoint.value;
  const distanceBps = currentPoint.value === 0 ? 0 : (latestClose - currentPoint.value) / currentPoint.value * 10_000;
  const slopeBps = previousPoint && previousPoint.value !== 0
    ? (currentPoint.value - previousPoint.value) / previousPoint.value * 10_000
    : 0;

  return buildSnapshot({
    engineId: "ANCHORED_VWAP",
    engineVersion: "1.0.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: policy,
    payload: {
      anchorType: policy.anchor.type,
      anchorCloseTime: candles[anchorIndex].closeTime,
      anchorIndex,
      current: currentPoint.value,
      standardDeviation: currentPoint.standardDeviation,
      distanceBps,
      slopeBps,
      upperBands: currentPoint.upperBands,
      lowerBands: currentPoint.lowerBands,
      points,
    },
  });
}