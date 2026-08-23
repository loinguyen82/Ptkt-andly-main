import type {
  Bias,
  ConfidenceBreakdownItem,
  Evidence,
  EvidenceFamily,
  RuleResult,
  TimeframeContextRow,
} from "../types.js";
import { clamp } from "../utils/numeric.js";

export interface ConfidenceConfig {
  familyCaps: Record<EvidenceFamily, number>;
  contradictionMultiplier: number;
  redundancyMultiplier: number;
  dataQualityPenalty: number;
}

export const DEFAULT_CONFIDENCE_CONFIG: ConfidenceConfig = {
  familyCaps: {
    ICHIMOKU: 20,
    STRUCTURE: 20,
    GEOMETRY: 15,
    LIQUIDITY: 15,
    VOLUME: 10,
    VOLATILITY: 5,
    TIMEFRAME: 15,
    MOMENTUM: 10,
  },
  contradictionMultiplier: 1,
  redundancyMultiplier: 0.4,
  dataQualityPenalty: 0,
};

export interface ConfidenceResult {
  score: number;
  positive: Evidence[];
  contradictions: Evidence[];
  familyScores: Partial<Record<EvidenceFamily, number>>;
  breakdown: ConfidenceBreakdownItem[];
  contradictionPenalty: number;
  mtfConflictPenalty: number;
}

function collectEvidence(rules: RuleResult[]): Evidence[] {
  return rules
    .filter(rule => rule.state !== "INVALIDATED" && rule.state !== "UNDEFINED")
    .flatMap(rule => rule.evidence);
}

function collectExplicitContradictions(rules: RuleResult[]): Evidence[] {
  return rules
    .filter(rule => rule.state !== "INVALIDATED" && rule.state !== "UNDEFINED")
    .flatMap(rule => rule.contradictions);
}

function uniqueEvidence(items: Evidence[]): Evidence[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

const FAMILY_LABELS: Record<EvidenceFamily, string> = {
  ICHIMOKU: "Tín hiệu Ichimoku",
  STRUCTURE: "Cấu trúc giá",
  GEOMETRY: "Trendline và hình học",
  LIQUIDITY: "Thanh khoản",
  VOLUME: "Khối lượng",
  VOLATILITY: "Biến động",
  TIMEFRAME: "Đồng thuận đa khung",
  MOMENTUM: "Động lượng",
};

export function scoreConfidence(args: {
  direction: Bias;
  rules: RuleResult[];
  externalEvidence?: Evidence[];
  timeframeContext?: TimeframeContextRow[];
  config?: ConfidenceConfig;
}): ConfidenceResult {
  const config = args.config ?? DEFAULT_CONFIDENCE_CONFIG;
  const all = [...collectEvidence(args.rules), ...(args.externalEvidence ?? [])];
  const explicitContradictions = collectExplicitContradictions(args.rules);
  const explicitContradictionIds = new Set(explicitContradictions.map(item => item.id));

  // Neutral evidence describes uncertainty/transition (for example price inside
  // Kumo). It must not increase a directional BULLISH/BEARISH confidence score.
  // It only supports a genuinely NEUTRAL bias and otherwise remains context.
  const positive = args.direction === "NEUTRAL"
    ? all.filter(item => item.direction === "NEUTRAL" && !explicitContradictionIds.has(item.id))
    : all.filter(item => item.direction === args.direction && !explicitContradictionIds.has(item.id));

  const directionalContradictions = args.direction === "NEUTRAL"
    ? all.filter(item => item.direction !== "NEUTRAL")
    : all.filter(item => item.direction !== "NEUTRAL" && item.direction !== args.direction);
  const contradictions = uniqueEvidence([...directionalContradictions, ...explicitContradictions]);

  const familyScores: Partial<Record<EvidenceFamily, number>> = {};
  const familyReasons = new Map<EvidenceFamily, string[]>();
  const seenRedundancy = new Set<string>();

  for (const item of positive) {
    let score = item.score;
    if (item.redundancyGroup) {
      if (seenRedundancy.has(item.redundancyGroup)) score *= config.redundancyMultiplier;
      seenRedundancy.add(item.redundancyGroup);
    }
    const current = familyScores[item.family] ?? 0;
    familyScores[item.family] = Math.min(config.familyCaps[item.family], current + score);
    const reasons = familyReasons.get(item.family) ?? [];
    if (!reasons.includes(item.label)) reasons.push(item.label);
    familyReasons.set(item.family, reasons);
  }

  let mtfScore = 0;
  const mtfReasons: string[] = [];
  for (const row of args.timeframeContext ?? []) {
    if (row.relationshipToPrimary === "ALIGNED") {
      mtfScore += 3;
      mtfReasons.push(`${row.timeframe} đồng thuận`);
    }
    if (row.relationshipToPrimary === "CONFLICTING") {
      mtfScore -= 4;
      mtfReasons.push(`${row.timeframe} xung đột`);
    }
  }
  familyScores.TIMEFRAME = clamp(
    (familyScores.TIMEFRAME ?? 0) + Math.max(0, mtfScore),
    0,
    config.familyCaps.TIMEFRAME,
  );
  if (mtfReasons.length) familyReasons.set("TIMEFRAME", mtfReasons);

  const rawPositive = Object.values(familyScores).reduce((sum, value) => sum + (value ?? 0), 0);
  const contradictionPenalty = contradictions.reduce((sum, item) => sum + item.score, 0) * config.contradictionMultiplier;
  // MTF conflict applies a double penalty: aligned timeframes add to TIMEFRAME family (+3 each),
  // but conflicting ones are excluded from TIMEFRAME and subtract via this direct penalty (-4 each).
  // This asymmetry strongly discourages counter-trend entries.
  const mtfConflictPenalty = Math.max(0, -mtfScore);

  // Neutral không được mặc định khởi đầu ở 35 rồi trông có vẻ chắc chắn.
  const base = args.direction === "NEUTRAL" ? 25 : 35;
  const score = clamp(
    base + rawPositive * 0.65 - contradictionPenalty * 0.45 - mtfConflictPenalty - config.dataQualityPenalty,
    0,
    100,
  );

  const breakdown = (Object.keys(config.familyCaps) as EvidenceFamily[]).map(family => {
    const familyScore = Math.round(familyScores[family] ?? 0);
    const reasons = familyReasons.get(family) ?? [];
    return {
      family,
      label: FAMILY_LABELS[family],
      score: familyScore,
      maxScore: config.familyCaps[family],
      reason: reasons.length ? reasons.slice(0, 3).join(" · ") : "Chưa có bằng chứng rõ từ nhóm này.",
    } satisfies ConfidenceBreakdownItem;
  });

  return {
    score: Math.round(score),
    positive,
    contradictions,
    familyScores,
    breakdown,
    contradictionPenalty,
    mtfConflictPenalty,
  };
}
