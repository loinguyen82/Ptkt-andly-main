import type {
  Bias,
  Candle,
  ConfluenceLevel,
  DataQualityReport,
  Evidence,
  IchimokuAnalysisSnapshot,
  IchimokuParams,
  TimeframeContextRow,
} from "./types.js";
import { calculateWilderAtr } from "./ichimoku/atr.js";
import { calculateIchimoku, DEFAULT_ICHIMOKU_PARAMS, validateIchimokuParams } from "./ichimoku/core.js";
import { extractIchimokuFeatures, DEFAULT_FEATURE_CONFIG, validateFeatureConfig, type FeatureConfig } from "./ichimoku/features.js";
import { detectIchimokuReactions, DEFAULT_REACTION_CONFIG, validateReactionConfig, type ReactionConfig } from "./ichimoku/reactions.js";
import { evaluateIchimokuRules } from "./analysis/rules.js";
import { classifyMarketRegime } from "./analysis/regime.js";
import { buildIchimokuConfluenceLevels } from "./analysis/confluence.js";
import { buildPivotConfluenceLevels, buildRangeLevels, DEFAULT_PIVOT_CONFIG, type PivotConfig } from "./analysis/structure.js";
import { buildTargetZones, DEFAULT_TARGET_CONFIG, type TargetConfig } from "./analysis/targets.js";
import { buildFuturePath, DEFAULT_PATH_CONFIG, type PathConfig } from "./analysis/path.js";
import { buildInvalidationLevels } from "./analysis/invalidations.js";
import { scoreConfidence, DEFAULT_CONFIDENCE_CONFIG, type ConfidenceConfig } from "./analysis/confidence.js";
import { generateScenarios } from "./analysis/scenarios.js";
import { explainAnalysis } from "./analysis/explanation.js";
import { countDuplicateCandles, countMissingCandles } from "./utils/series.js";
import { timeframeToMs } from "./mtf/timeframe.js";

export interface EngineConfig {
  version: string;
  ichimoku: IchimokuParams;
  atrLength: number;
  minimumBars: number;
  preferredBars: number;
  feature: FeatureConfig;
  reaction: ReactionConfig;
  pivot: PivotConfig;
  target: TargetConfig;
  path: PathConfig;
  confidence: ConfidenceConfig;
}

export type EngineConfigOverrides = Omit<Partial<EngineConfig>,
  "ichimoku" | "feature" | "reaction" | "pivot" | "target" | "path" | "confidence"
> & {
  ichimoku?: Partial<IchimokuParams>;
  feature?: Partial<FeatureConfig>;
  reaction?: Partial<ReactionConfig>;
  pivot?: Partial<PivotConfig>;
  target?: Partial<TargetConfig>;
  path?: Partial<PathConfig>;
  confidence?: Partial<Omit<ConfidenceConfig, "familyCaps">> & {
    familyCaps?: Partial<ConfidenceConfig["familyCaps"]>;
  };
};

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  version: "1.1.0",
  ichimoku: DEFAULT_ICHIMOKU_PARAMS,
  atrLength: 14,
  minimumBars: 104,
  preferredBars: 500,
  feature: DEFAULT_FEATURE_CONFIG,
  reaction: DEFAULT_REACTION_CONFIG,
  pivot: DEFAULT_PIVOT_CONFIG,
  target: DEFAULT_TARGET_CONFIG,
  path: DEFAULT_PATH_CONFIG,
  confidence: DEFAULT_CONFIDENCE_CONFIG,
};

export interface AnalyzeInput {
  candles: Candle[];
  externalLevels?: ConfluenceLevel[];
  timeframeContext?: TimeframeContextRow[];
  previousSnapshot?: IchimokuAnalysisSnapshot;
  /** Instrument tick size. When supplied it consistently drives reactions and target clustering. */
  tickSize?: number;
  /** Injectable clock for deterministic replay/backtests. */
  generatedAt?: number;
}

function validateCandles(candles: Candle[]): void {
  if (candles.length === 0) throw new Error("At least one candle is required");
  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i]!;
    if (!candle.symbol.trim()) throw new Error(`Candle at index ${i} has no symbol`);
    if (!Number.isFinite(timeframeToMs(candle.timeframe))) throw new Error(`Invalid timeframe at index ${i}`);
    if (!candle.isClosed) throw new Error(`Candle at index ${i} is not closed`);
    if (
      !Number.isSafeInteger(candle.openTime) ||
      !Number.isSafeInteger(candle.closeTime) ||
      candle.openTime < 0 ||
      candle.closeTime <= candle.openTime
    ) {
      throw new Error(`Invalid candle time at index ${i}`);
    }
    const prices = [candle.open, candle.high, candle.low, candle.close];
    if (
      prices.some(price => !Number.isFinite(price) || price <= 0) ||
      !(candle.low <= candle.open && candle.low <= candle.close && candle.high >= candle.open && candle.high >= candle.close)
    ) {
      throw new Error(`Invalid OHLC at index ${i}`);
    }
    if (candle.volume !== undefined && (!Number.isFinite(candle.volume) || candle.volume < 0)) {
      throw new Error(`Invalid volume at index ${i}`);
    }
    if (i > 0 && candle.openTime <= candles[i - 1]!.openTime) throw new Error("Candles must be strictly ordered by openTime");
  }
  const symbol = candles[0]!.symbol;
  const timeframe = candles[0]!.timeframe;
  if (candles.some(c => c.symbol !== symbol || c.timeframe !== timeframe)) {
    throw new Error("All candles must share symbol and timeframe");
  }
}

function validateEngineConfig(config: EngineConfig): void {
  validateIchimokuParams(config.ichimoku);
  validateFeatureConfig(config.feature);
  validateReactionConfig(config.reaction);
  if (!config.version.trim()) throw new Error("Engine version is required");
  if (!Number.isInteger(config.atrLength) || config.atrLength <= 0) throw new Error("ATR length must be positive");
  if (!Number.isInteger(config.minimumBars) || config.minimumBars <= 0) throw new Error("minimumBars must be positive");
  if (!Number.isInteger(config.preferredBars) || config.preferredBars < config.minimumBars) {
    throw new Error("preferredBars must be an integer greater than or equal to minimumBars");
  }
  if (!Number.isInteger(config.pivot.leftBars) || config.pivot.leftBars < 0 || !Number.isInteger(config.pivot.rightBars) || config.pivot.rightBars < 0) {
    throw new Error("Pivot leftBars and rightBars must be non-negative integers");
  }
  if (config.pivot.leftBars + config.pivot.rightBars === 0) {
    throw new Error("At least one pivot confirmation side is required");
  }
  if (!Number.isInteger(config.pivot.maxLevels) || config.pivot.maxLevels <= 0) {
    throw new Error("Pivot maxLevels must be positive");
  }
  if (!Number.isInteger(config.target.maxTargets) || config.target.maxTargets <= 0) {
    throw new Error("Target maxTargets must be positive");
  }
  for (const tickSize of [config.reaction.tickSize, config.target.tickSize]) {
    if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("Engine tick sizes must be positive");
  }
  const nonNegative = [
    config.feature.flatAtrFactor,
    config.feature.chikouBodyWindow,
    config.feature.chikouNearAtr,
    config.pivot.zoneAtrFactor,
    config.target.clusterAtrFactor,
    config.target.clusterPercentFactor,
    config.target.clusterTicks,
    config.target.minimumTargetPercent,
    config.target.minimumTargetAtr,
    config.target.minimumTargetFamilies,
    config.target.hardMinimumTargetPercent,
    config.target.minimumCheckpointPercent,
    config.target.minimumCheckpointAtr,
    config.path.binAtrFactor,
    config.confidence.contradictionMultiplier,
    config.confidence.redundancyMultiplier,
    config.confidence.dataQualityPenalty,
    ...Object.values(config.confidence.familyCaps),
  ];
  if (nonNegative.some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error("Engine thresholds and score weights must be non-negative finite numbers");
  }
}

function validateExternalLevels(levels: ConfluenceLevel[]): void {
  levels.forEach((level, index) => {
    if (
      !Number.isFinite(level.priceMin) ||
      !Number.isFinite(level.priceMax) ||
      level.priceMin > level.priceMax ||
      !Number.isFinite(level.strength) ||
      level.strength < 0
    ) {
      throw new Error(`Invalid external confluence level at index ${index}`);
    }
  });
}

function dataQuality(candles: Candle[], config: EngineConfig): DataQualityReport {
  const expectedInterval = timeframeToMs(candles[0]!.timeframe);
  const missingCandles = countMissingCandles(candles, expectedInterval);
  const duplicateCandles = countDuplicateCandles(candles);
  const warnings: string[] = [];
  if (candles.length < config.minimumBars) warnings.push(`Chưa đủ ${config.minimumBars} candle cho toàn bộ Chikou/Kumo rules.`);
  if (candles.length < config.preferredBars) warnings.push(`Khuyến nghị ít nhất ${config.preferredBars} candle để structure map ổn định.`);
  if (missingCandles > 0) warnings.push(`Phát hiện khoảng ${missingCandles} candle bị thiếu.`);
  if (duplicateCandles > 0) warnings.push(`Phát hiện ${duplicateCandles} candle trùng timestamp.`);
  return {
    candleCount: candles.length,
    missingCandles,
    duplicateCandles,
    ichimokuReady: candles.length >= config.ichimoku.senkouBLength + config.ichimoku.displacement,
    chikouCloudReady: candles.length >= config.ichimoku.senkouBLength + config.ichimoku.displacement * 2,
    structureReady: candles.length >= Math.max(100, config.pivot.leftBars + config.pivot.rightBars + 1),
    warnings,
  };
}

function automaticDataQualityPenalty(report: DataQualityReport): number {
  let penalty = 0;
  if (!report.ichimokuReady) penalty += 10;
  else if (!report.chikouCloudReady) penalty += 5;
  if (!report.structureReady) penalty += 4;
  if (report.missingCandles > 0) {
    penalty += Math.min(15, report.missingCandles / Math.max(1, report.candleCount) * 100);
  }
  if (report.duplicateCandles > 0) penalty += Math.min(10, report.duplicateCandles * 2);
  return Math.round(penalty);
}

function structuralEvidence(levels: ConfluenceLevel[], bias: Bias, currentPrice: number): Evidence[] {
  const directional = levels.filter(level => bias === "BULLISH" ? level.priceMax > currentPrice : bias === "BEARISH" ? level.priceMin < currentPrice : false);
  const families = new Map<string, ConfluenceLevel[]>();
  for (const level of directional) {
    const list = families.get(level.family) ?? [];
    list.push(level);
    families.set(level.family, list);
  }
  const output: Evidence[] = [];
  for (const [family, list] of families) {
    const strongest = [...list].sort((a, b) => b.strength - a.strength)[0];
    if (!strongest) continue;
    output.push({
      id: `structure-${family}`,
      label: `${strongest.label} hỗ trợ target map`,
      detail: `Có ${list.length} mức thuộc family ${family} theo hướng phân tích.`,
      family: strongest.family,
      direction: bias,
      score: Math.min(10, strongest.strength),
      redundancyGroup: `target-${family}`,
      timeframe: strongest.timeframe,
      price: (strongest.priceMin + strongest.priceMax) / 2,
    });
  }
  return output;
}

export class IchimokuRuleEngine {
  readonly config: EngineConfig;

  constructor(config: EngineConfigOverrides = {}) {
    this.config = {
      ...DEFAULT_ENGINE_CONFIG,
      ...config,
      ichimoku: { ...DEFAULT_ENGINE_CONFIG.ichimoku, ...(config.ichimoku ?? {}) },
      feature: { ...DEFAULT_ENGINE_CONFIG.feature, ...(config.feature ?? {}) },
      reaction: { ...DEFAULT_ENGINE_CONFIG.reaction, ...(config.reaction ?? {}) },
      pivot: { ...DEFAULT_ENGINE_CONFIG.pivot, ...(config.pivot ?? {}) },
      target: { ...DEFAULT_ENGINE_CONFIG.target, ...(config.target ?? {}) },
      path: { ...DEFAULT_ENGINE_CONFIG.path, ...(config.path ?? {}) },
      confidence: {
        ...DEFAULT_ENGINE_CONFIG.confidence,
        ...(config.confidence ?? {}),
        familyCaps: {
          ...DEFAULT_ENGINE_CONFIG.confidence.familyCaps,
          ...(config.confidence?.familyCaps ?? {}),
        },
      },
    };
    validateEngineConfig(this.config);
  }

  analyze(input: AnalyzeInput): IchimokuAnalysisSnapshot {
    validateCandles(input.candles);
    validateExternalLevels(input.externalLevels ?? []);
    if (input.tickSize !== undefined && (!Number.isFinite(input.tickSize) || input.tickSize <= 0)) {
      throw new Error("Analyze tickSize must be positive");
    }
    if (input.generatedAt !== undefined && !Number.isFinite(input.generatedAt)) {
      throw new Error("generatedAt must be finite");
    }
    const candles = input.candles;
    const latest = candles[candles.length - 1]!;
    if (
      input.previousSnapshot &&
      (input.previousSnapshot.symbol !== latest.symbol || input.previousSnapshot.timeframe !== latest.timeframe)
    ) {
      throw new Error("previousSnapshot must belong to the same symbol and timeframe");
    }
    const tickSize = input.tickSize ?? this.config.reaction.tickSize;
    const reactionConfig = { ...this.config.reaction, tickSize };
    const targetConfig = { ...this.config.target, tickSize };
    const quality = dataQuality(candles, this.config);
    const atr = calculateWilderAtr(candles, this.config.atrLength);
    const latestAtr = atr[atr.length - 1] ?? Math.max(latest.high - latest.low, latest.close * 0.001);
    const ichimoku = calculateIchimoku(candles, this.config.ichimoku);
    const features = extractIchimokuFeatures(candles, ichimoku, atr, this.config.ichimoku, this.config.feature);
    const reactions = detectIchimokuReactions(candles, ichimoku, atr, this.config.ichimoku, reactionConfig);
    const activeRules = evaluateIchimokuRules(candles, ichimoku, this.config.ichimoku, features, reactions);
    const regimeResult = classifyMarketRegime(features, activeRules);
    const internalLevels = buildIchimokuConfluenceLevels(candles, ichimoku, features);
    const pivotLevels = buildPivotConfluenceLevels(candles, latestAtr, latest.timeframe, this.config.pivot);
    const rangeLevels = buildRangeLevels(candles, latest.timeframe);
    const confluences = [...internalLevels, ...pivotLevels, ...rangeLevels, ...(input.externalLevels ?? [])];
    const targets = buildTargetZones({
      currentPrice: latest.close,
      direction: regimeResult.bias,
      levels: confluences,
      atr: latestAtr,
      config: targetConfig,
    });
    const path = buildFuturePath(latest.close, targets, confluences, latestAtr, regimeResult.bias, this.config.path);
    const invalidations = buildInvalidationLevels(candles, ichimoku, regimeResult.bias);
    const timeframeContext = input.timeframeContext ?? [];
    const confidence = scoreConfidence({
      direction: regimeResult.bias,
      rules: activeRules,
      externalEvidence: structuralEvidence(confluences, regimeResult.bias, latest.close),
      timeframeContext,
      config: {
        ...this.config.confidence,
        dataQualityPenalty: this.config.confidence.dataQualityPenalty + automaticDataQualityPenalty(quality),
      },
    });
    const scenarios = generateScenarios({
      symbol: latest.symbol,
      timeframe: latest.timeframe,
      bias: regimeResult.bias,
      regime: regimeResult.regime,
      rules: activeRules,
      path,
      targets,
      invalidations,
      confidenceScore: confidence.score,
    });
    const explanation = explainAnalysis({
      candle: latest,
      bias: regimeResult.bias,
      regime: regimeResult.regime,
      confidenceScore: confidence.score,
      confidenceBreakdown: confidence.breakdown,
      features,
      ichimoku,
      confluences,
      reactions,
      rules: activeRules,
      targets,
      invalidations,
      primary: scenarios.primary,
      timeframeContext,
      previousSnapshot: input.previousSnapshot,
    });

    return {
      version: this.config.version,
      symbol: latest.symbol,
      timeframe: latest.timeframe,
      candleOpenTime: latest.openTime,
      candleCloseTime: latest.closeTime,
      generatedAt: input.generatedAt ?? Date.now(),
      provisional: false,
      params: this.config.ichimoku,
      features,
      bias: regimeResult.bias,
      regime: regimeResult.regime,
      confidenceScore: confidence.score,
      activeRules,
      reactions,
      primaryScenario: scenarios.primary,
      alternativeScenario: scenarios.alternative,
      failureScenario: scenarios.failure,
      targets,
      invalidations,
      confluences,
      contradictions: confidence.contradictions,
      timeframeContext,
      explanation,
      dataQuality: quality,
      ichimoku,
      atr,
    };
  }
}
