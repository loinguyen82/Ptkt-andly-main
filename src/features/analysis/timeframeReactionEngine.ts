import type { AutomatedAnalysisType } from "@/analysis-settings/automated-analysis-type";
import { automatedAnalysisDistance } from "@/analysis-settings/automated-analysis-type";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
import type { Timeframe } from "@/data/tradingData";
import { autoTrendlineCandle, type EngineOutput, type Trendline, type TrendlineSide } from "@/spidertrend-auto-trendline";
import { analyzeTrendlineRuntime } from "./trendlineRuntime";

export const FEATURED_REACTION_TIMEFRAMES: readonly Timeframe[] = ["15M", "1H", "4H", "1D"];
export const MIN_REACTION_SCORE = 60;

export type TimeframeReactionSourceKind = "TRENDLINE" | "STRUCTURE";

export interface TimeframeReactionLevel {
  price: number;
  score: number;
  touches: number;
  confirmedReactions: number;
  distancePercent: number;
  sourceKind: TimeframeReactionSourceKind;
  sourceObjectId: string;
  /** Timeframe that produced the technical object; distinct from chart/confirmation timeframe. */
  sourceTimeframe?: string;
  /** Present when the caller can prove the latest closed-candle cutoff. */
  asOfCloseTime?: number;
}

export interface TimeframeReactionLevels {
  long?: TimeframeReactionLevel;
  short?: TimeframeReactionLevel;
}

interface ReactionCandidate extends TimeframeReactionLevel {
  id: string;
}

interface StructuralReactionPoint {
  index: number;
  price: number;
  reactionMove: number;
}

function projectedPrice(line: Trendline, index: number): number {
  return line.geometry.scaleMode === "LINEAR"
    ? line.geometry.slope * index + line.geometry.intercept
    : Math.exp(line.geometry.slope * index + line.geometry.intercept);
}

function roundToTick(price: number, tickSize: number): number {
  return Number((Math.round(price / tickSize) * tickSize).toPrecision(15));
}

function compareReactionQuality(left: TimeframeReactionLevel, right: TimeframeReactionLevel): number {
  return right.score - left.score
    || right.confirmedReactions - left.confirmedReactions
    || left.distancePercent - right.distancePercent;
}

function bestReactionLevel(
  levels: readonly (TimeframeReactionLevel | undefined)[],
): TimeframeReactionLevel | undefined {
  let best: TimeframeReactionLevel | undefined;
  for (const candidate of levels) {
    if (!candidate) continue;
    if (!best || compareReactionQuality(candidate, best) < 0) best = candidate;
  }
  return best;
}

function averageTrueRange(candles: readonly BinanceFuturesKline[], length = 14): number {
  const ranges = candles.slice(-Math.max(2, length + 1)).map((candle, index, rows) => {
    const previousClose = rows[index - 1]?.close ?? candle.close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  });
  return ranges.reduce((sum, value) => sum + value, 0) / Math.max(1, ranges.length);
}

function structuralReactionPoints(
  candles: readonly BinanceFuturesKline[],
  side: "UPPER" | "LOWER",
  atr: number,
): StructuralReactionPoint[] {
  const radius = 3;
  const confirmationWindow = 5;
  const points: StructuralReactionPoint[] = [];
  for (let index = radius; index < candles.length - confirmationWindow; index += 1) {
    const candle = candles[index];
    const before = candles.slice(index - radius, index);
    const after = candles.slice(index + 1, index + radius + 1);
    const confirmation = candles.slice(index + 1, index + confirmationWindow + 1);
    const isPivot = side === "UPPER"
      ? before.every((row) => candle.high > row.high) && after.every((row) => candle.high >= row.high)
      : before.every((row) => candle.low < row.low) && after.every((row) => candle.low <= row.low);
    if (!isPivot) continue;

    const price = side === "UPPER" ? candle.high : candle.low;
    const reactionMove = side === "UPPER"
      ? price - Math.min(...confirmation.map((row) => row.low))
      : Math.max(...confirmation.map((row) => row.high)) - price;
    if (reactionMove < atr * 0.45) continue;
    points.push({ index, price, reactionMove });
  }
  return points;
}

function clusterStructuralLevels(
  points: readonly StructuralReactionPoint[],
  currentPrice: number,
  side: "UPPER" | "LOWER",
  atr: number,
  tickSize: number,
  candleCount: number,
  asOfCloseTime: number,
  sourceTimeframe?: string,
): TimeframeReactionLevel | undefined {
  const tolerance = Math.max(tickSize * 5, atr * 0.3);
  const clusters: StructuralReactionPoint[][] = [];
  for (const point of [...points].sort((left, right) => left.price - right.price)) {
    const cluster = clusters.find((rows) => {
      const center = rows.reduce((sum, row) => sum + row.price, 0) / rows.length;
      return Math.abs(center - point.price) <= tolerance;
    });
    if (cluster) cluster.push(point);
    else clusters.push([point]);
  }

  return clusters.flatMap((cluster): ReactionCandidate[] => {
    if (cluster.length < 2) return [];
    const rawPrice = cluster.reduce((sum, point) => sum + point.price, 0) / cluster.length;
    const price = roundToTick(rawPrice, tickSize);
    const onExpectedSide = side === "UPPER" ? price > currentPrice : price < currentPrice;
    if (!onExpectedSide) return [];

    const averageMove = cluster.reduce((sum, point) => sum + point.reactionMove, 0) / cluster.length;
    const latestIndex = Math.max(...cluster.map((point) => point.index));
    const freshness = Math.max(0, 1 - (candleCount - 1 - latestIndex) / Math.max(1, candleCount));
    const score = Math.min(100, Math.round(50 + Math.min(4, cluster.length) * 7 + Math.min(2, averageMove / Math.max(atr, tickSize)) * 8 + freshness * 6));
    const sourceObjectId = `structure-reaction:${side}:${price}`;
    return [{
      id: sourceObjectId,
      price,
      score,
      touches: cluster.length,
      confirmedReactions: cluster.length,
      distancePercent: Math.abs(price - currentPrice) / currentPrice * 100,
      sourceKind: "STRUCTURE",
      sourceObjectId,
      ...(sourceTimeframe === undefined ? {} : { sourceTimeframe }),
      asOfCloseTime,
    }];
  }).sort((left, right) =>
    compareReactionQuality(left, right)
    || left.id.localeCompare(right.id),
  )[0];
}

export function analyzeStructuralReactionLevels(
  candles: readonly BinanceFuturesKline[],
  tickSize: number,
  sourceTimeframe?: string,
): TimeframeReactionLevels {
  const closedCandles = candles.filter((candle) => candle.isClosed === true);
  const latestClosedCandle = closedCandles.at(-1);
  const currentPrice = latestClosedCandle?.close;
  const asOfCloseTime = latestClosedCandle?.closeTime;
  if (!currentPrice
    || !Number.isFinite(asOfCloseTime)
    || asOfCloseTime! < 0
    || closedCandles.length < 30
    || !Number.isFinite(tickSize)
    || tickSize <= 0) return {};
  const atr = averageTrueRange(closedCandles);
  if (!Number.isFinite(atr) || atr <= 0) return {};
  return {
    short: clusterStructuralLevels(structuralReactionPoints(closedCandles, "UPPER", atr), currentPrice, "UPPER", atr, tickSize, closedCandles.length, asOfCloseTime!, sourceTimeframe),
    long: clusterStructuralLevels(structuralReactionPoints(closedCandles, "LOWER", atr), currentPrice, "LOWER", atr, tickSize, closedCandles.length, asOfCloseTime!, sourceTimeframe),
  };
}

function candidateForSide(
  lines: readonly Trendline[],
  side: TrendlineSide,
  currentPrice: number,
  currentIndex: number,
  tickSize: number,
  minimumScore: number,
  timeframe: string,
  asOfCloseTime?: number,
): ReactionCandidate | undefined {
  return lines
    .flatMap((line): ReactionCandidate[] => {
      if (line.geometry.side !== side || !line.features.tradeEligible) return [];
      const score = line.score?.totalScore ?? 0;
      const confirmedReactions = side === "LOWER" ? line.features.bounceUp : line.features.bounceDown;
      if (score < minimumScore || confirmedReactions < 1) return [];

      const rawPrice = projectedPrice(line, currentIndex);
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) return [];
      const price = roundToTick(rawPrice, tickSize);
      const isCorrectSide = side === "UPPER" ? price > currentPrice : price < currentPrice;
      if (!isCorrectSide) return [];

      const sourceObjectId = `trendline:${timeframe}:${line.id}`;
      return [{
        id: line.id,
        price,
        score: Math.round(score),
        touches: line.features.hits,
        confirmedReactions,
        distancePercent: Math.abs(price - currentPrice) / currentPrice * 100,
        sourceKind: "TRENDLINE",
        sourceObjectId,
        sourceTimeframe: timeframe,
        ...(asOfCloseTime === undefined ? {} : { asOfCloseTime }),
      }];
    })
    .sort((left, right) =>
      compareReactionQuality(left, right)
      || left.id.localeCompare(right.id),
    )[0];
}

export function selectTimeframeReactionLevels(
  output: EngineOutput,
  currentPrice: number,
  tickSize: number,
  minimumScore = MIN_REACTION_SCORE,
  asOfCloseTime?: number,
): TimeframeReactionLevels {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0 || !Number.isFinite(tickSize) || tickSize <= 0) return {};
  if (asOfCloseTime !== undefined && (!Number.isFinite(asOfCloseTime) || asOfCloseTime < 0)) return {};
  const currentIndex = Math.max(0, output.diagnostics.candleCount - 1);
  const candidatePool = output.moreLines.length > 0 ? output.moreLines : output.mostRelevantLines;
  return {
    short: candidateForSide(candidatePool, "UPPER", currentPrice, currentIndex, tickSize, minimumScore, output.timeframe, asOfCloseTime),
    long: candidateForSide(candidatePool, "LOWER", currentPrice, currentIndex, tickSize, minimumScore, output.timeframe, asOfCloseTime),
  };
}

export function analyzeTimeframeReactionLevels(input: {
  symbol: string;
  timeframe: Timeframe;
  candles: readonly BinanceFuturesKline[];
  tickSize: number;
  analysisType?: AutomatedAnalysisType;
}): TimeframeReactionLevels {
  const closedCandles = input.candles.filter((candle) => candle.isClosed === true);
  const latestClosedCandle = closedCandles.at(-1);
  const currentPrice = latestClosedCandle?.close;
  const asOfCloseTime = latestClosedCandle?.closeTime;
  if (!currentPrice || !Number.isFinite(asOfCloseTime) || asOfCloseTime! < 0) return {};

  const output = analyzeTrendlineRuntime({ input: {
    symbol: input.symbol,
    timeframe: input.timeframe,
    candles: closedCandles.map((candle) => autoTrendlineCandle(candle)),
    tickSize: input.tickSize,
    drawingInput: "WICK",
    settings: {
      hlLength: automatedAnalysisDistance(input.analysisType ?? "standard", input.timeframe),
    },
  } });

  const trendlineLevels = selectTimeframeReactionLevels(output, currentPrice, input.tickSize, MIN_REACTION_SCORE, asOfCloseTime!);
  const structuralLevels = analyzeStructuralReactionLevels(closedCandles, input.tickSize, input.timeframe);
  return {
    // Each producer has already selected its best candidate for this side with
    // the same quality order. Ranking those per-source maxima is therefore the
    // same result as ranking the combined candidate pool, without leaking each
    // producer's internal candidates into the UI contract.
    short: bestReactionLevel([trendlineLevels.short, structuralLevels.short]),
    long: bestReactionLevel([trendlineLevels.long, structuralLevels.long]),
  };
}
