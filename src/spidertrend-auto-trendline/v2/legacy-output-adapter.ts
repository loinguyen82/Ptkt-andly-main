import type { EngineOutput, Trendline, TrendlineFeatures, TrendlineGeometry, TrendlineTouch } from "../types.js";
import { linePriceAt } from "./geometry.js";
import { resolveBarValues } from "./adapters.js";
import { SPIDERTREND_CANONICAL_V2 } from "./profile.js";
import { trendlineV2SnapshotId } from "./snapshot-identity.js";
import type { Candle, RankedTrendline, TrendlineEngineProfile, TrendlineSnapshot } from "./types.js";

export interface LegacyOutputAdapterInput {
  symbol: string;
  timeframe: string;
  tickSize: number;
  candles: readonly Candle[];
  profile?: TrendlineEngineProfile;
}

function normalizedScore(line: RankedTrendline, totalLines: number): number {
  const bestRank = Math.min(...line.evaluations.map((evaluation) => evaluation.rank), totalLines + 1);
  const denominator = Math.max(totalLines - 1, 1);
  return Math.max(0, Math.min(100, Math.round((1 - (bestRank - 1) / denominator) * 100)));
}

function project(line: RankedTrendline, index: number): number {
  return linePriceAt(line.geometry, index);
}

function mapFeatures(line: RankedTrendline, candles: readonly Candle[], profile: TrendlineEngineProfile): TrendlineFeatures {
  const side = line.geometry.side === "RESISTANCE" ? "UPPER" : "LOWER";
  const currentIndex = Math.max(0, candles.length - 1);
  const currentPrice = candles[currentIndex]?.close ?? Number.NaN;
  const linePrice = project(line, currentIndex);
  const touches: TrendlineTouch[] = line.interactions
    .filter((interaction) => side === "UPPER" ? interaction.highTouch : interaction.lowTouch)
    .map((interaction) => {
      const candle = candles[interaction.index]!;
      const selected = resolveBarValues(candle, profile.chartType, profile.drawingInput);
      return {
        index: interaction.index,
        time: candle.time,
        price: side === "UPPER" ? selected.upper : selected.lower,
        isAnchor: interaction.index === line.geometry.anchorA.index || interaction.index === line.geometry.anchorB.index,
      };
    });
  const raw25 = line.context.priceDev25;
  const raw50 = line.context.priceDev50;
  const raw75 = line.context.priceDev75;
  const currentDistance = Number.isFinite(linePrice) && Number.isFinite(currentPrice) ? Math.abs(linePrice - currentPrice) : Number.POSITIVE_INFINITY;
  const tradeEligible = line.context.points >= profile.confirmation.minimumDistinctPoints && touches.length >= profile.confirmation.minimumDistinctPoints;
  return {
    hits: touches.length,
    points: line.context.points,
    points2x: line.context.points2x,
    pointsHigh: side === "UPPER" ? line.context.points : 0,
    pointsLow: side === "LOWER" ? line.context.points : 0,
    pointsHigh2x: side === "UPPER" ? line.context.points2x : 0,
    pointsLow2x: side === "LOWER" ? line.context.points2x : 0,
    bounceUp: line.context.bounceUp,
    bounceDown: line.context.bounceDown,
    peaksUp: line.context.peaksUp,
    peaksDown: line.context.peaksDown,
    violations: line.context.violations,
    length: line.context.length,
    seriesLength: line.context.seriesLength,
    priceDev25: 1 / (1 + Math.max(0, raw25)),
    priceDev50: 1 / (1 + Math.max(0, raw50)),
    priceDev75: 1 / (1 + Math.max(0, raw75)),
    rawPriceDev25: raw25,
    rawPriceDev50: raw50,
    rawPriceDev75: raw75,
    currentDistance,
    currentDistanceAtr: Number.isFinite(line.proximityDistanceAtr) ? line.proximityDistanceAtr : Number.POSITIVE_INFINITY,
    lastTouchIndex: touches.at(-1)?.index,
    tradeEligible,
    touches,
  };
}

function mapGeometry(line: RankedTrendline): TrendlineGeometry {
  const side: "UPPER" | "LOWER" = line.geometry.side === "RESISTANCE" ? "UPPER" : "LOWER";
  const anchorA = { id: `${line.geometry.id}:A`, index: line.geometry.anchorA.index, time: line.geometry.anchorA.time, price: line.geometry.anchorA.price, side, segmentId: 0, confirmedAtIndex: line.geometry.anchorA.index };
  const anchorB = { id: `${line.geometry.id}:B`, index: line.geometry.anchorB.index, time: line.geometry.anchorB.time, price: line.geometry.anchorB.price, side, segmentId: 0, confirmedAtIndex: line.geometry.anchorB.index };
  return { id: `v2:${line.geometry.id}`, side, anchorA, anchorB, scaleMode: "LINEAR", slope: line.geometry.slopePerBar, intercept: line.geometry.intercept };
}

function mapLine(line: RankedTrendline, snapshot: TrendlineSnapshot, input: LegacyOutputAdapterInput): Trendline | null {
  const currentIndex = snapshot.truthWindow.endIndex;
  const startPrice = project(line, line.geometry.anchorA.index);
  const endPrice = project(line, currentIndex);
  if (![startPrice, endPrice].every((value) => Number.isFinite(value) && value > 0)) return null;
  const profile = input.profile ?? SPIDERTREND_CANONICAL_V2;
  const totalScore = normalizedScore(line, snapshot.lines.length);
  const features = mapFeatures(line, input.candles, profile);
  const owner = line.evaluations.slice().sort((left, right) => left.percentile - right.percentile || left.rank - right.rank)[0];
  const formula = profile.formulas.find((row) => row.id === line.ownerFormulaId) ?? profile.formulas.find((row) => row.id === owner?.formulaId);
  return {
    id: `v2:${line.geometry.id}`,
    geometry: mapGeometry(line),
    features,
    nomination: { lineId: `v2:${line.geometry.id}`, ownerFormulaId: owner?.formulaId ?? line.ownerFormulaId ?? "V2", ownerTrendSetId: line.ownerTrendSetKey ?? owner?.trendSetKey ?? "V2", bestPercentile: totalScore / 100, rawOwnerScore: owner?.rawScore ?? 0 },
    semanticTrendSetId: line.ownerTrendSetKey ?? owner?.trendSetKey ?? "V2",
    displayColor: formula?.configuredColor ?? "#42a5f5",
    score: { totalScore, rejectionScore: Math.min(100, features.peaksUp * 25 + features.peaksDown * 25), touchScore: Math.min(100, features.hits * 18), violationScore: Math.max(0, 100 - features.violations * 15), confluenceScore: 0, proximityScore: line.passesProximity ? 100 : 0, reasons: [`V2 rank ${Math.min(...line.evaluations.map((evaluation) => evaluation.rank), 0)}`, `${features.hits} touches`, `${features.violations} violations`] },
    membership: { inAll: snapshot.quality.allIds.includes(line.geometry.id), inMoreLines: snapshot.quality.moreIds.includes(line.geometry.id), inMostRelevant: snapshot.quality.mostRelevantIds.includes(line.geometry.id) },
  };
}

function orderIds(ids: readonly string[], lines: ReadonlyMap<string, Trendline>): Trendline[] {
  return ids.map((id) => lines.get(id)).filter((line): line is Trendline => Boolean(line)).sort((left, right) => (right.score?.totalScore ?? 0) - (left.score?.totalScore ?? 0) || left.id.localeCompare(right.id));
}

export function adaptTrendlineSnapshot(snapshot: TrendlineSnapshot, input: LegacyOutputAdapterInput): EngineOutput {
  const started = performance.now();
  const profile = input.profile ?? SPIDERTREND_CANONICAL_V2;
  const warnings: string[] = [];
  const byId = new Map<string, Trendline>();
  let invalidProjectionCount = 0;
  for (const candidate of snapshot.lines) {
    const line = mapLine(candidate, snapshot, input);
    if (line) byId.set(candidate.geometry.id, line);
    else invalidProjectionCount += 1;
  }
  if (invalidProjectionCount > 0) warnings.push("V2_INVALID_PROJECTION");
  if (byId.size === 0) warnings.push("V2_NO_CONFIRMED_LINES");
  const allLines = orderIds(snapshot.quality.allIds, byId);
  const moreLines = orderIds(snapshot.quality.moreIds, byId);
  const mostRelevantLines = orderIds(snapshot.quality.mostRelevantIds, byId);
  const snapshotId = trendlineV2SnapshotId({
    symbol: input.symbol,
    timeframe: input.timeframe,
    tickSize: input.tickSize,
    candles: input.candles,
    profile,
    truthWindow: snapshot.truthWindow,
  });
  return {
    snapshotId,
    symbol: input.symbol,
    timeframe: input.timeframe,
    engineVersion: "V2",
    allLines,
    moreLines,
    mostRelevantLines,
    diagnostics: {
      candleCount: input.candles.length,
      segmentCount: 1,
      reactionHighCount: snapshot.reactionFlags.highN.filter(Boolean).length,
      reactionLowCount: snapshot.reactionFlags.lowN.filter(Boolean).length,
      latentPairCount: snapshot.lines.reduce((sum, line) => sum + line.geometry.sourcePairs.length, 0),
      generatedGeometryCount: snapshot.lines.length,
      cappedGeometryCount: snapshot.lines.length,
      dedupedGeometryCount: snapshot.lines.length,
      allCount: allLines.length,
      moreCount: moreLines.length,
      mostRelevantCount: mostRelevantLines.length,
      capApplied: false,
      runtimeMs: performance.now() - started,
      warnings,
      engineVersion: "V2",
    },
  };
}
