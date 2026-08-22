import { calculateIchimoku, DEFAULT_ICHIMOKU_PARAMS } from "./calculator";
import { extractFeatures } from "./features";
import { detectReactions } from "./reactions";
import { evaluateRules } from "./rules";
import { classifyRegime } from "./regime";
import { buildPath } from "./targets";
import type {
  Bias,
  IchimokuAnalysisSnapshot,
  IchimokuCandle,
  IchimokuParams,
  InvalidationLevel,
  Scenario,
  TargetZone,
  PathSegment,
} from "./types";

export interface AnalyzeIchimokuInput {
  symbol: string;
  timeframe: string;
  candles: readonly IchimokuCandle[];
  params?: IchimokuParams;
  tickSize?: number;
}

function validateClosedCandles(candles: readonly IchimokuCandle[]): void {
  candles.forEach((candle, index) => {
    const values = [candle.time, candle.open, candle.high, candle.low, candle.close];
    if (
      values.some(value => !Number.isFinite(value)) ||
      candle.open <= 0 ||
      candle.high <= 0 ||
      candle.low <= 0 ||
      candle.close <= 0 ||
      candle.low > Math.min(candle.open, candle.close) ||
      candle.high < Math.max(candle.open, candle.close)
    ) {
      throw new Error(`Invalid candle at index ${index}`);
    }
    if (index > 0 && candle.time <= candles[index - 1]!.time) {
      throw new Error("Candles must be strictly ordered by time");
    }
  });
}

function scenario(
  type: Scenario["type"],
  direction: Scenario["direction"],
  score: number,
  targets: readonly TargetZone[],
  path: readonly PathSegment[] = [],
): Scenario {
  return {
    type,
    direction,
    confidenceScore: score,
    targets,
    path,
    narrative: `Kịch bản ${type.toLowerCase()} ${direction.toLowerCase()}`,
  };
}

function directionalTargets(
  bias: Bias,
  last: IchimokuCandle,
  tenkan: number | undefined,
): TargetZone[] {
  if (bias === "NEUTRAL") return [];
  const targetPrice = bias === "BULLISH"
    ? Math.max(last.high, tenkan ?? last.high)
    : Math.min(last.low, tenkan ?? last.low);
  return [{
    id: "X",
    priceMin: targetPrice,
    priceMax: targetPrice,
    representativePrice: targetPrice,
    distancePercent: last.close === 0 ? 0 : (targetPrice - last.close) / last.close * 100,
    confluences: ["Ichimoku"],
  }];
}

function directionalInvalidations(
  bias: Bias,
  last: IchimokuCandle,
  tenkan: number | undefined,
  kijun: number | undefined,
): InvalidationLevel[] {
  if (bias === "NEUTRAL") return [];
  return [
    { kind: "SOFT", price: tenkan ?? last.close, rationale: "Đóng qua Tenkan" },
    { kind: "STRUCTURAL", price: kijun ?? last.close, rationale: "Đóng qua Kijun" },
    {
      kind: "FULL",
      price: bias === "BULLISH" ? last.low : last.high,
      rationale: "Phá cực trị của nến phân tích",
    },
  ];
}

export function analyzeIchimoku({
  symbol,
  timeframe,
  candles,
  params = DEFAULT_ICHIMOKU_PARAMS,
  tickSize,
}: AnalyzeIchimokuInput): IchimokuAnalysisSnapshot {
  if (!symbol.trim()) throw new Error("Symbol is required");
  if (!timeframe.trim()) throw new Error("Timeframe is required");
  // This legacy compatibility engine still requires the same explicit final
  // marker as the canonical analysis path.
  const closed = candles.filter(candle => candle.isClosed === true);
  if (closed.length === 0) throw new Error("At least one closed candle is required");
  validateClosedCandles(closed);
  if (tickSize !== undefined && (!Number.isFinite(tickSize) || tickSize <= 0)) {
    throw new Error("tickSize must be positive");
  }

  const result = calculateIchimoku(closed, params);
  const features = extractFeatures(closed, result);
  const { bias, regime, confidence } = classifyRegime(features);
  const last = closed[closed.length - 1]!;
  const resolvedTickSize = tickSize ?? Math.max(last.close * 1e-6, Number.EPSILON);
  const reactions = detectReactions(closed, result, resolvedTickSize);
  const activeRules = evaluateRules(closed, result);
  const kijun = result.kijun[result.kijun.length - 1];
  const tenkan = result.tenkan[result.tenkan.length - 1];
  const targets = directionalTargets(bias, last, tenkan);
  const invalidations = directionalInvalidations(bias, last, tenkan, kijun);
  const path = buildPath(last.close, targets, []);
  const failureDirection: Bias = bias === "BULLISH" ? "BEARISH" : bias === "BEARISH" ? "BULLISH" : "NEUTRAL";
  const warnings: string[] = [];
  const ichimokuReadyBars = params.senkouBLength + params.displacement;
  const chikouCloudReadyBars = params.senkouBLength + params.displacement * 2;
  if (closed.length < chikouCloudReadyBars) {
    warnings.push("PHÂN TÍCH MỘT PHẦN: chưa đủ dữ liệu Chikou/Kumo.");
  }
  if (closed.length !== candles.length) {
    warnings.push(`Đã bỏ qua ${candles.length - closed.length} nến chưa đóng.`);
  }

  return {
    version: "ichimoku-v1",
    symbol,
    timeframe,
    candleTime: last.time,
    generatedAt: last.time,
    provisional: false,
    params,
    result,
    features,
    bias,
    regime,
    confidenceScore: confidence,
    reactions,
    activeRules,
    targets,
    invalidations,
    primaryScenario: scenario("PRIMARY", bias, confidence, targets, path),
    alternativeScenario: scenario("ALTERNATIVE", "NEUTRAL", 100 - confidence, []),
    failureScenario: scenario("FAILURE", failureDirection, 100 - confidence, []),
    explanation: `Cấu trúc ${timeframe} hiện ${regime}; Confidence ${confidence}/100.`,
    dataQuality: {
      candleCount: closed.length,
      ichimokuReady: closed.length >= ichimokuReadyBars,
      chikouCloudReady: closed.length >= chikouCloudReadyBars,
      warnings,
    },
  };
}
