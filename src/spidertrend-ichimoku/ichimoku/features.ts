import type {
  Candle,
  IchimokuFeatures,
  IchimokuParams,
  IchimokuSeries,
  MaybeNumber,
  NumberSeries,
} from "../types.js";
import { clamp, safeDivide } from "../utils/numeric.js";

export interface FeatureConfig {
  slopeLookback: number;
  flatLookbackMax: number;
  flatAtrFactor: number;
  chikouBodyWindow: number;
  chikouNearAtr: number;
}

export const DEFAULT_FEATURE_CONFIG: FeatureConfig = {
  slopeLookback: 3,
  flatLookbackMax: 20,
  flatAtrFactor: 0.01,
  chikouBodyWindow: 2,
  chikouNearAtr: 0.5,
};

export function validateFeatureConfig(config: FeatureConfig): void {
  if (!Number.isInteger(config.slopeLookback) || config.slopeLookback <= 0) {
    throw new Error("Feature slopeLookback must be a positive integer");
  }
  if (!Number.isInteger(config.flatLookbackMax) || config.flatLookbackMax <= 0) {
    throw new Error("Feature flatLookbackMax must be a positive integer");
  }
  if (!Number.isInteger(config.chikouBodyWindow) || config.chikouBodyWindow < 0) {
    throw new Error("Feature chikouBodyWindow must be a non-negative integer");
  }
  if (
    !Number.isFinite(config.flatAtrFactor) ||
    config.flatAtrFactor < 0 ||
    !Number.isFinite(config.chikouNearAtr) ||
    config.chikouNearAtr < 0
  ) {
    throw new Error("Feature ATR factors must be non-negative finite numbers");
  }
}

function normalizedSlope(
  series: NumberSeries,
  index: number,
  lookback: number,
  atr: MaybeNumber,
): number {
  const current = series[index];
  const previous = series[index - lookback];
  if (current === undefined || previous === undefined || atr === undefined || atr <= 0) return 0;
  return (current - previous) / atr;
}

function countFlatBars(
  series: NumberSeries,
  index: number,
  tolerance: number,
  maxBars: number,
): number {
  const current = series[index];
  if (current === undefined) return 0;
  let count = 1;
  for (let i = index - 1; i >= 0 && count < maxBars; i -= 1) {
    const value = series[i];
    if (value === undefined || Math.abs(value - current) > tolerance) break;
    count += 1;
  }
  return count;
}

function polarity(a: MaybeNumber, b: MaybeNumber): IchimokuFeatures["currentCloudPolarity"] {
  if (a === undefined || b === undefined) return "UNDEFINED";
  if (a > b) return "BULLISH";
  if (a < b) return "BEARISH";
  return "FLAT";
}

function calculateChikouClearance(
  candles: Candle[],
  ichimoku: IchimokuSeries,
  params: IchimokuParams,
  atr: MaybeNumber,
  index: number,
  config: FeatureConfig,
): { score: number; obstacles: number } {
  const coordinate = index - params.displacement;
  if (coordinate < 0 || atr === undefined || atr <= 0) return { score: 0, obstacles: 0 };

  const chikou = candles[index]!.close;
  const start = Math.max(0, coordinate - config.chikouBodyWindow);
  const end = Math.min(candles.length - 1, coordinate + config.chikouBodyWindow);
  let obstacles = 0;
  let score = 50;

  let maxHistoricalHigh = -Infinity;
  let minHistoricalLow = Infinity;
  for (let i = start; i <= end; i += 1) {
    const candle = candles[i]!;
    maxHistoricalHigh = Math.max(maxHistoricalHigh, candle.high);
    minHistoricalLow = Math.min(minHistoricalLow, candle.low);
    const bodyMin = Math.min(candle.open, candle.close);
    const bodyMax = Math.max(candle.open, candle.close);
    if (chikou >= bodyMin - atr * 0.05 && chikou <= bodyMax + atr * 0.05) obstacles += 1;
  }

  if (chikou > maxHistoricalHigh) score += 20;
  else if (chikou < minHistoricalLow) score -= 20;
  else score -= 10;

  const pastCloudUpper = ichimoku.currentCloudUpper[coordinate];
  const pastCloudLower = ichimoku.currentCloudLower[coordinate];
  if (pastCloudUpper !== undefined && chikou > pastCloudUpper) score += 20;
  if (pastCloudLower !== undefined && chikou < pastCloudLower) score -= 20;
  if (
    pastCloudUpper !== undefined &&
    pastCloudLower !== undefined &&
    chikou >= pastCloudLower &&
    chikou <= pastCloudUpper
  ) {
    obstacles += 2;
    score -= 15;
  }

  if (Math.abs(chikou - maxHistoricalHigh) <= atr * config.chikouNearAtr) obstacles += 1;
  score -= Math.min(25, obstacles * 5);
  return { score: clamp(score, 0, 100), obstacles };
}

function findKumoTwistDistance(
  ichimoku: IchimokuSeries,
  params: IchimokuParams,
  index: number,
): number | undefined {
  const currentRawIndex = index - params.displacement;
  const firstRawIndexVisibleAhead = Math.max(0, currentRawIndex + 1);
  const currentA = currentRawIndex >= 0 ? ichimoku.senkouARaw[currentRawIndex] : undefined;
  const currentB = currentRawIndex >= 0 ? ichimoku.senkouBRaw[currentRawIndex] : undefined;
  let previousDiff = currentA === undefined || currentB === undefined ? undefined : currentA - currentB;

  for (let rawIndex = firstRawIndexVisibleAhead; rawIndex <= index; rawIndex += 1) {
    const a = ichimoku.senkouARaw[rawIndex];
    const b = ichimoku.senkouBRaw[rawIndex];
    if (a === undefined || b === undefined) continue;
    const diff = a - b;
    if (previousDiff !== undefined && ((diff > 0 && previousDiff <= 0) || (diff < 0 && previousDiff >= 0))) {
      return rawIndex + params.displacement - index;
    }
    previousDiff = diff;
  }
  return undefined;
}

export function extractIchimokuFeatures(
  candles: Candle[],
  ichimoku: IchimokuSeries,
  atrSeries: NumberSeries,
  params: IchimokuParams,
  config: FeatureConfig = DEFAULT_FEATURE_CONFIG,
): IchimokuFeatures {
  validateFeatureConfig(config);
  const index = candles.length - 1;
  if (index < 0) throw new Error("Cannot extract features without candles");

  const candle = candles[index]!;
  const atr = atrSeries[index];
  const upper = ichimoku.currentCloudUpper[index];
  const lower = ichimoku.currentCloudLower[index];
  const tenkan = ichimoku.tenkanRaw[index];
  const kijun = ichimoku.kijunRaw[index];
  const spanA = ichimoku.currentSpanA[index];
  const spanB = ichimoku.currentSpanB[index];
  const futureA = ichimoku.futureSpanA[index];
  const futureB = ichimoku.futureSpanB[index];

  let pricePosition: IchimokuFeatures["pricePosition"] = "UNDEFINED";
  if (upper !== undefined && lower !== undefined) {
    pricePosition = candle.close > upper ? "ABOVE_KUMO" : candle.close < lower ? "BELOW_KUMO" : "INSIDE_KUMO";
  }

  let tenkanVsKijun: IchimokuFeatures["tenkanVsKijun"] = "UNDEFINED";
  if (tenkan !== undefined && kijun !== undefined) {
    tenkanVsKijun = tenkan > kijun ? "ABOVE" : tenkan < kijun ? "BELOW" : "EQUAL";
  }

  const cloudThickness = spanA === undefined || spanB === undefined ? 0 : Math.abs(spanA - spanB);
  const previousA = ichimoku.currentSpanA[index - 1];
  const previousB = ichimoku.currentSpanB[index - 1];
  const previousThickness = previousA === undefined || previousB === undefined ? cloudThickness : Math.abs(previousA - previousB);
  const cloudThicknessAtr = atr === undefined ? 0 : safeDivide(cloudThickness, atr);
  const previousAtr = atrSeries[index - 1];
  const previousThicknessAtr = previousAtr === undefined ? cloudThicknessAtr : safeDivide(previousThickness, previousAtr);
  const futureCloudThickness = futureA === undefined || futureB === undefined ? 0 : Math.abs(futureA - futureB);
  const previousFutureA = ichimoku.futureSpanA[index - 1];
  const previousFutureB = ichimoku.futureSpanB[index - 1];
  const previousFutureCloudThickness = previousFutureA === undefined || previousFutureB === undefined
    ? futureCloudThickness
    : Math.abs(previousFutureA - previousFutureB);
  const futureCloudThicknessAtr = atr === undefined ? 0 : safeDivide(futureCloudThickness, atr);
  const previousFutureCloudThicknessAtr = previousAtr === undefined
    ? futureCloudThicknessAtr
    : safeDivide(previousFutureCloudThickness, previousAtr);
  const flatTolerance = atr === undefined ? 0 : atr * config.flatAtrFactor;
  const chikou = calculateChikouClearance(candles, ichimoku, params, atr, index, config);

  return {
    pricePosition,
    tenkanVsKijun,
    currentCloudPolarity: polarity(spanA, spanB),
    futureCloudPolarity: polarity(futureA, futureB),
    tenkanSlope: normalizedSlope(ichimoku.tenkanRaw, index, config.slopeLookback, atr),
    kijunSlope: normalizedSlope(ichimoku.kijunRaw, index, config.slopeLookback, atr),
    spanASlope: normalizedSlope(ichimoku.currentSpanA, index, config.slopeLookback, atr),
    spanBSlope: normalizedSlope(ichimoku.currentSpanB, index, config.slopeLookback, atr),
    cloudThickness,
    cloudThicknessAtr,
    // Future Kumo polarity is derived from the raw Senkou values at the
    // latest closed candle and projected forward by `displacement`. Measure
    // expansion in that same projected coordinate space; the visible current
    // cloud belongs to raw values from `index - displacement`.
    cloudExpansionRate: futureCloudThicknessAtr - previousFutureCloudThicknessAtr,
    tenkanFlatBars: countFlatBars(ichimoku.tenkanRaw, index, flatTolerance, config.flatLookbackMax),
    kijunFlatBars: countFlatBars(ichimoku.kijunRaw, index, flatTolerance, config.flatLookbackMax),
    spanAFlatBars: countFlatBars(ichimoku.currentSpanA, index, flatTolerance, config.flatLookbackMax),
    spanBFlatBars: countFlatBars(ichimoku.currentSpanB, index, flatTolerance, config.flatLookbackMax),
    futureSpanAFlatBars: countFlatBars(ichimoku.futureSpanA, index, flatTolerance, config.flatLookbackMax),
    futureSpanBFlatBars: countFlatBars(ichimoku.futureSpanB, index, flatTolerance, config.flatLookbackMax),
    distanceToTenkanAtr: tenkan === undefined || atr === undefined ? 0 : safeDivide(candle.close - tenkan, atr),
    distanceToKijunAtr: kijun === undefined || atr === undefined ? 0 : safeDivide(candle.close - kijun, atr),
    distanceToCloudAtr:
      upper === undefined || lower === undefined || atr === undefined
        ? 0
        : candle.close > upper
          ? safeDivide(candle.close - upper, atr)
          : candle.close < lower
            ? safeDivide(candle.close - lower, atr)
            : 0,
    chikouClearanceScore: chikou.score,
    chikouObstacleCount: chikou.obstacles,
    kumoTwistDistanceBars: findKumoTwistDistance(ichimoku, params, index),
  };
}
