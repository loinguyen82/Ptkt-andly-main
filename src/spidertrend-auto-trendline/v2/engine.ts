import { wilderAtr } from "./atr.js";
import { detectGaps } from "./gaps.js";
import { applyCandidateCap, buildCandidateGeometries } from "./geometry.js";
import { evaluateLine } from "./interactions.js";
import { assertEvidenceStrictRunnable } from "./profile.js";
import { allocateQuality, applyProximity } from "./quality.js";
import { scoreAndRank } from "./ranking.js";
import { buildAnchors, detectReactionFlags } from "./reaction.js";
import { evaluateFormula } from "./formula.js";
import type {
  Candle,
  RankedTrendline,
  TrendlineEngineProfile,
  TrendlineSnapshot,
  TruthWindow,
} from "./types.js";

function validateInput(candles: readonly Candle[], window: TruthWindow, profile: TrendlineEngineProfile): void {
  assertEvidenceStrictRunnable(profile);
  if (candles.length === 0) throw new Error("At least one candle is required");
  if (!Number.isInteger(window.startIndex) || !Number.isInteger(window.endIndex)
    || window.startIndex < 0 || window.endIndex >= candles.length || window.startIndex > window.endIndex) {
    throw new Error(`Invalid Truth window [${window.startIndex}, ${window.endIndex}] for ${candles.length} candles`);
  }
  if (profile.reaction.hlLength <= 0 || !Number.isInteger(profile.reaction.hlLength)) {
    throw new Error("hlLength must be a positive integer");
  }
  if (!Number.isInteger(profile.atr.period) || profile.atr.period <= 0
    || !Number.isInteger(profile.peaks.atrPeriod) || profile.peaks.atrPeriod <= 0
    || !Number.isInteger(profile.proximity.atrPeriod) || profile.proximity.atrPeriod <= 0) {
    throw new Error("ATR periods must be positive integers");
  }
  if (!Number.isFinite(profile.gap.atrFactor) || profile.gap.atrFactor < 0
    || !Number.isFinite(profile.peaks.atrFactor) || profile.peaks.atrFactor < 0
    || !Number.isFinite(profile.proximity.factor) || profile.proximity.factor < 0
    || !Number.isFinite(profile.geometry.dedupePriceEpsilon) || profile.geometry.dedupePriceEpsilon < 0
    || !Number.isFinite(profile.touch.epsilon) || profile.touch.epsilon < 0) {
    throw new Error("Trendline tolerances and factors must be non-negative and finite");
  }
  if (!Number.isInteger(profile.confirmation.minimumDistinctPoints) || profile.confirmation.minimumDistinctPoints < 1) {
    throw new Error("minimumDistinctPoints must be a positive integer");
  }
  if (!Number.isInteger(profile.candidateCap.maxLines) || profile.candidateCap.maxLines <= 0) {
    throw new Error("maxLines must be a positive integer");
  }
  if (!Number.isFinite(profile.quality.mostRelevantFraction) || profile.quality.mostRelevantFraction <= 0 || profile.quality.mostRelevantFraction > 1
    || !Number.isFinite(profile.quality.moreFraction)
    || profile.quality.moreFraction < profile.quality.mostRelevantFraction || profile.quality.moreFraction > 1) {
    throw new Error("moreFraction must be between mostRelevantFraction and 1");
  }
  if (profile.formulas.filter(row => row.enabled).length === 0) {
    throw new Error("At least one formula row must be enabled");
  }
  const enabled = profile.formulas.filter(row => row.enabled);
  if (enabled.some(row => !row.id.trim() || !row.expression.trim())) throw new Error("Enabled formula IDs and expressions must be non-empty");
  if (new Set(enabled.map(row => row.id)).size !== enabled.length) throw new Error("Enabled formula IDs must be unique");
  const formulaProbe = { length: 1, seriesLength: 1, hits: 0, points: 0, points2x: 0, bounceUp: 0, bounceDown: 0, peaksUp: 0, peaksDown: 0, violations: 0, priceDev25: 0, priceDev50: 0, priceDev75: 0 };
  for (const row of enabled) {
    const probeScore = evaluateFormula(row.expression, formulaProbe);
    if (!Number.isFinite(probeScore)) throw new Error(`Formula ${row.id} must evaluate to a finite number`);
  }
  for (let i = 1; i < candles.length; i += 1) {
    if (candles[i]!.time <= candles[i - 1]!.time) throw new Error("Candles must have strictly increasing time");
  }
  for (const candle of candles) {
    if (![candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume ?? 0].every(Number.isFinite)
      || candle.high < Math.max(candle.open, candle.close, candle.low)
      || candle.low > Math.min(candle.open, candle.close, candle.high)) {
      throw new Error("Invalid trendline candle");
    }
    if (profile.chartType === "RAINDROP" && profile.drawingInput === "BODY"
      && (!Number.isFinite(candle.leftVwap) || !Number.isFinite(candle.rightVwap))) {
      throw new Error("Raindrop BODY input requires finite leftVwap and rightVwap");
    }
  }
}

export function analyzeTrendlines(
  candles: readonly Candle[],
  truthWindow: TruthWindow,
  profile: TrendlineEngineProfile,
): TrendlineSnapshot {
  validateInput(candles, truthWindow, profile);

  const reactionFlags = detectReactionFlags(candles, truthWindow, profile);
  const anchors = buildAnchors(candles, reactionFlags, truthWindow, profile);
  const atr = wilderAtr(candles, profile.atr.period);
  const gaps = detectGaps(candles, atr, profile);
  const geometries = applyCandidateCap(
    buildCandidateGeometries(anchors, gaps, profile),
    profile,
  );

  const rankedLines: RankedTrendline[] = [];
  for (const geometry of geometries) {
    const evaluated = evaluateLine(candles, geometry, reactionFlags, truthWindow, profile);
    if (evaluated.distinctConfirmationPoints < profile.confirmation.minimumDistinctPoints) continue;
    rankedLines.push({
      geometry,
      interactions: evaluated.interactions,
      context: evaluated.context,
      evaluations: [],
      allTrendSetMemberships: [],
      passesProximity: true,
      proximityDistanceAtr: 0,
    });
  }

  scoreAndRank(rankedLines, profile);
  applyProximity(candles, rankedLines, truthWindow, profile);
  const quality = allocateQuality(rankedLines, profile);

  return {
    profileId: profile.id,
    truthWindow: { ...truthWindow },
    reactionFlags,
    lines: rankedLines,
    quality,
  };
}
