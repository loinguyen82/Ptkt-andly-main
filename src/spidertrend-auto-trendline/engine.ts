import { DEFAULT_ENGINE_SETTINGS } from "./config.js";
import { fingerprint } from "@/core/fingerprint";
import type { EngineInput, EngineOutput, EngineSettings, FormulaNomination, Trendline, TrendlineFeatures } from "./types.js";
import { calculateWilderAtr } from "./core/atr.js";
import { detectSegments } from "./core/segments.js";
import { detectReactionPoints } from "./core/reaction.js";
import { buildGeometry, generatePairs } from "./core/geometry.js";
import { extractFeatures } from "./core/features.js";
import { evaluateAndRank, nominateBestFormula } from "./formula/ranking.js";
import { evaluateFormula } from "./formula/runtime.js";
import { dedupeLines } from "./core/dedupe.js";
import { selectMoreLines, selectMostRelevant } from "./core/quality.js";

function scoreLine(line: Trendline, currentPrice: number, currentIndex: number): Trendline["score"] {
  const touchScore = Math.min(100, line.features.hits * 18);
  const confirmedBounces = line.geometry.side === "LOWER" ? line.features.bounceUp : line.features.bounceDown;
  const bounceQuality = confirmedBounces / Math.max(1, line.features.hits);
  const rejectionScore = Math.min(100, Math.round(bounceQuality * 55 + Math.min(1, (line.features.peaksUp + line.features.peaksDown) / Math.max(1, line.features.hits)) * 25 + Math.min(1, line.features.points / 3) * 20));
  const violationScore = Math.max(0, 100 - line.features.violations * 15);
  const linePrice = priceAt(line, currentIndex);
  // Native quality must be stable when another engine adds, removes, or
  // revises a level. Cross-engine confluence is composed by the integration
  // layer after Trendline has produced its own immutable snapshot.
  const confluenceScore = 0;
  const proximityScore = Math.max(0, 100 - (Math.abs(linePrice - currentPrice) / Math.max(currentPrice, Number.EPSILON)) * 10_000);
  // Confluence used to account for 10% of this display score. It is now
  // deliberately composed outside the immutable native snapshot, so retain
  // a true 0..100 native scale by normalizing the remaining quality weights
  // instead of silently capping every line at 90.
  const nativeWeight = 0.35 + 0.2 + 0.1 + 0.1 + 0.15;
  const totalScore = Math.min(100, Math.round((
    rejectionScore * 0.35
    + touchScore * 0.2
    + violationScore * 0.1
    + proximityScore * 0.1
    + (line.nomination.bestPercentile * 100) * 0.15
  ) / nativeWeight));
  return { totalScore, rejectionScore, touchScore, violationScore, confluenceScore, proximityScore, reasons: [`${line.features.hits} touches`, `${confirmedBounces} confirmed bounces`, `${line.features.violations} violations`] };
}

function mergeSettings(overrides?: Partial<EngineSettings>): EngineSettings {
  return { ...DEFAULT_ENGINE_SETTINGS, ...overrides, formulas: overrides?.formulas ?? DEFAULT_ENGINE_SETTINGS.formulas };
}
function snapshotId(input: EngineInput, candles: readonly EngineInput["candles"][number][], settings: EngineSettings): string {
  // Legacy external-level fields are retained only as a backwards-compatible
  // input shape. They are intentionally ignored by native identity.
  return `${input.symbol}:${input.timeframe}:${fingerprint({ candles, settings, tickSize: input.tickSize })}`;
}
function priceAt(line: Trendline, index: number) {
  return line.geometry.scaleMode === "LINEAR" ? line.geometry.slope * index + line.geometry.intercept : Math.exp(line.geometry.slope * index + line.geometry.intercept);
}
function validateInput(input: EngineInput, candles: readonly EngineInput["candles"][number][], settings: EngineSettings): void {
  if (!input.symbol.trim() || !input.timeframe.trim()) throw new Error("Trendline symbol and timeframe are required");
  if (!Number.isFinite(input.tickSize) || input.tickSize <= 0) throw new Error("Trendline tickSize must be positive and finite");
  for (const [name, value] of [["hlLength", settings.hlLength], ["reactionLeftBars", settings.reactionLeftBars], ["reactionRightBars", settings.reactionRightBars], ["atrLength", settings.atrLength], ["maxAllLines", settings.maxAllLines], ["mostRelevantMaxLines", settings.mostRelevantMaxLines], ["minimumTradeTouches", settings.minimumTradeTouches], ["pointsWindow", settings.pointsWindow]] as const) {
    if (!Number.isInteger(value) || value <= 0) throw new Error(`Trendline ${name} must be a positive integer`);
  }
  if (!Number.isInteger(settings.touchTickTolerance) || settings.touchTickTolerance < 0) throw new Error("Trendline touchTickTolerance must be a non-negative integer");
  if (!Number.isFinite(settings.mostRelevantTopPercent) || settings.mostRelevantTopPercent <= 0 || settings.mostRelevantTopPercent > 1) throw new Error("Trendline mostRelevantTopPercent must be in (0, 1]");
  if (!Number.isFinite(settings.minimumScore) || settings.minimumScore < 0 || settings.minimumScore > 100) throw new Error("Trendline minimumScore must be in [0, 100]");
  for (const [name, value] of [["islandAtrFactor", settings.islandAtrFactor], ["peakAtrMultiplier", settings.peakAtrMultiplier], ["proximityAtrFactor", settings.proximityAtrFactor]] as const) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Trendline ${name} must be non-negative and finite`);
  }
  if (settings.formulas.length === 0 || new Set(settings.formulas.map((formula) => formula.id)).size !== settings.formulas.length || settings.formulas.some((formula) => !formula.id.trim() || !formula.expression.trim())) throw new Error("Trendline formulas must have unique non-empty IDs and expressions");
  if (settings.moreLinesPolicy.mode === "LOOSE_GLOBAL_PERCENTILE" && (!Number.isFinite(settings.moreLinesPolicy.percentile) || settings.moreLinesPolicy.percentile <= 0 || settings.moreLinesPolicy.percentile > 1)) throw new Error("More Lines percentile must be in (0, 1]");
  if (settings.moreLinesPolicy.mode === "PER_FORMULA_QUOTA_UNION" && (!Number.isInteger(settings.moreLinesPolicy.quotaPerFormula) || settings.moreLinesPolicy.quotaPerFormula <= 0)) throw new Error("More Lines quotaPerFormula must be a positive integer");
  const formulaProbe: TrendlineFeatures = { hits: 0, points: 0, points2x: 0, pointsHigh: 0, pointsLow: 0, pointsHigh2x: 0, pointsLow2x: 0, bounceUp: 0, bounceDown: 0, peaksUp: 0, peaksDown: 0, violations: 0, length: 1, seriesLength: 1, priceDev25: 0, priceDev50: 0, priceDev75: 0, rawPriceDev25: 0, rawPriceDev50: 0, rawPriceDev75: 0, currentDistance: 0, currentDistanceAtr: 0, tradeEligible: false, touches: [] };
  for (const formula of settings.formulas) {
    if (!Number.isFinite(evaluateFormula(formula.expression, formulaProbe))) {
      throw new Error(`Trendline formula ${formula.id} must evaluate to a finite number`);
    }
  }
  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    if (![candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume ?? 0].every(Number.isFinite)
      || candle.high < Math.max(candle.open, candle.close, candle.low)
      || candle.low > Math.min(candle.open, candle.close, candle.high)
      || (index > 0 && candle.time <= candles[index - 1].time)) {
      throw new Error("Invalid closed trendline candle sequence");
    }
  }
}
export class SpidertrendAutoTrendlineEngine {
  analyze(input: EngineInput): EngineOutput {
    const started = performance.now();
    const settings = mergeSettings(input.settings);
    const candles = input.candles.filter(c => c.closed);
    validateInput(input, candles, settings);
    const warnings: string[] = [];
    if (candles.length < Math.max(settings.atrLength, settings.reactionLeftBars + settings.reactionRightBars + 3)) {
      warnings.push("NOT_ENOUGH_CLOSED_CANDLES");
      return { snapshotId: snapshotId(input, candles, settings), symbol: input.symbol, timeframe: input.timeframe, engineVersion: "V1", allLines: [], moreLines: [], mostRelevantLines: [], diagnostics: { candleCount: candles.length, segmentCount: 0, reactionHighCount: 0, reactionLowCount: 0, latentPairCount: 0, generatedGeometryCount: 0, cappedGeometryCount: 0, dedupedGeometryCount: 0, allCount: 0, moreCount: 0, mostRelevantCount: 0, capApplied: false, runtimeMs: performance.now() - started, warnings, engineVersion: "V1" } };
    }
    const atr = calculateWilderAtr(candles, settings.atrLength);
    const segments = detectSegments(candles, atr, settings.islandAtrFactor, settings.gapPolicy);
    const reactions = detectReactionPoints(candles, segments, settings.reactionLeftBars, settings.reactionRightBars, settings.reactionTiePolicy);
    const pairs = generatePairs(reactions, settings.hlLength, settings.pairDistancePolicy);
    const geometries = pairs.map(p => buildGeometry(p, settings.priceScaleMode)).filter((x): x is NonNullable<typeof x> => x !== null);
    const capped = [...geometries].sort((a, b) => b.anchorB.index - a.anchorB.index
      || (b.anchorB.index - b.anchorA.index) - (a.anchorB.index - a.anchorA.index)
      || a.id.localeCompare(b.id)).slice(0, settings.maxAllLines);
    const capApplied = geometries.length > capped.length;
    if (capApplied) warnings.push("ALL_UNIVERSE_CAPPED");
    const provisional: Trendline[] = capped.map(g => ({ id: g.id, geometry: g, features: extractFeatures(candles, atr, g, input.tickSize, settings), nomination: { lineId: g.id, ownerFormulaId: "PENDING", ownerTrendSetId: "PENDING", bestPercentile: 0, rawOwnerScore: Number.NEGATIVE_INFINITY }, semanticTrendSetId: "PENDING", displayColor: g.side === "UPPER" ? "#ef4444" : "#06b6d4", membership: { inAll: true, inMoreLines: false, inMostRelevant: false } }));
    const evaluations = evaluateAndRank(provisional, settings.formulas);
    const byNom = new Map(nominateBestFormula(evaluations).map(n => [n.lineId, n]));
    const byFormula = new Map(settings.formulas.map(f => [f.id, f]));
    const nominated = provisional.map(line => { const n = byNom.get(line.id) ?? line.nomination; const f = byFormula.get(n.ownerFormulaId); const next = { ...line, nomination: n, semanticTrendSetId: n.ownerTrendSetId, displayColor: f?.displayColor ?? line.displayColor }; return { ...next, score: scoreLine(next, candles.at(-1)!.close, candles.length - 1) }; });
    const deduped = dedupeLines(nominated, candles.length - 1, input.tickSize);
    const qualified = deduped.filter((line) => (line.score?.totalScore ?? 0) >= settings.minimumScore);
    const selected = selectMostRelevant(qualified, settings);
    const policyMore = selectMoreLines(qualified, evaluations, settings);
    const moreSeed = settings.moreLinesPolicy.mode === "DISABLED_UNTIL_CALIBRATED"
      ? policyMore
      : [...policyMore, ...selected];
    const moreSeedIds = new Set(moreSeed.map((line) => line.id));
    const more = deduped.filter((line) => moreSeedIds.has(line.id));
    const ids = new Set(selected.map(x => x.id));
    const moreIds = new Set(more.map(x => x.id));
    const selectedById = new Map(selected.map((line) => [line.id, line]));
    const all = deduped.map(line => ({ ...line, supplemental: selectedById.get(line.id)?.supplemental, membership: { inAll: true, inMoreLines: moreIds.has(line.id), inMostRelevant: ids.has(line.id) } }));
    const byId = new Map(all.map(x => [x.id, x]));
    const mostRelevant = selected.map(x => byId.get(x.id)!);
    return { snapshotId: snapshotId(input, candles, settings), symbol: input.symbol, timeframe: input.timeframe, engineVersion: "V1", allLines: all, moreLines: more.map(x => byId.get(x.id)!), mostRelevantLines: mostRelevant, diagnostics: { candleCount: candles.length, segmentCount: segments.length, reactionHighCount: reactions.filter(x => x.side === "UPPER").length, reactionLowCount: reactions.filter(x => x.side === "LOWER").length, latentPairCount: pairs.length, generatedGeometryCount: geometries.length, cappedGeometryCount: capped.length, dedupedGeometryCount: deduped.length, allCount: all.length, moreCount: more.length, mostRelevantCount: mostRelevant.length, capApplied, runtimeMs: performance.now() - started, warnings, engineVersion: "V1" } };
  }
}
