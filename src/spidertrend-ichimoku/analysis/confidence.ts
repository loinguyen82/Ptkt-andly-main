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

function strongestEvidenceByRedundancyGroup(items: readonly Evidence[]): Map<string, string> {
  const strongest = new Map<string, Evidence>();
  for (const item of items) {
    if (!item.redundancyGroup) continue;
    const current = strongest.get(item.redundancyGroup);
    if (!current
      || item.score > current.score
      || (item.score === current.score && item.id.localeCompare(current.id) < 0)) {
      strongest.set(item.redundancyGroup, item);
    }
  }
  return new Map([...strongest].map(([group, item]) => [group, item.id]));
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
  const all = uniqueEvidence([...collectEvidence(args.rules), ...(args.externalEvidence ?? [])]);
  const explicitContradictions = uniqueEvidence(collectExplicitContradictions(args.rules));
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
  const strongestByGroup = strongestEvidenceByRedundancyGroup(positive);

  for (const item of positive) {
    const isRedundant = item.redundancyGroup
      ? strongestByGroup.get(item.redundancyGroup) !== item.id
      : false;
    const score = isRedundant ? item.score * config.redundancyMultiplier : item.score;
    const current = familyScores[item.family] ?? 0;
    familyScores[item.family] = Math.min(config.familyCaps[item.family], current + score);
    const reasons = familyReasons.get(item.family) ?? [];
    if (!reasons.includes(item.label)) reasons.push(item.label);
    familyReasons.set(item.family, reasons);
  }

  let mtfAlignmentBonus = 0;
  let mtfConflictPenalty = 0;
  const mtfReasons: string[] = [];
  for (const row of args.timeframeContext ?? []) {
    if (row.relationshipToPrimary === "ALIGNED") {
      mtfAlignmentBonus += 3;
      mtfReasons.push(`${row.timeframe} đồng thuận`);
    }
    if (row.relationshipToPrimary === "CONFLICTING") {
      mtfConflictPenalty += 4;
      mtfReasons.push(`${row.timeframe} xung đột`);
    }
  }
  familyScores.TIMEFRAME = clamp(
    (familyScores.TIMEFRAME ?? 0) + mtfAlignmentBonus,
    0,
    config.familyCaps.TIMEFRAME,
  );
  if (mtfReasons.length) familyReasons.set("TIMEFRAME", mtfReasons);

  const rawPositive = Object.values(familyScores).reduce((sum, value) => sum + (value ?? 0), 0);
  const strongestContradictionByGroup = strongestEvidenceByRedundancyGroup(contradictions);
  const contradictionPenalty = contradictions.reduce((sum, item) => {
    const isRedundant = item.redundancyGroup
      ? strongestContradictionByGroup.get(item.redundancyGroup) !== item.id
      : false;
    return sum + (isRedundant ? item.score * config.redundancyMultiplier : item.score);
  }, 0) * config.contradictionMultiplier;
  // Alignment and conflict are independent facts. An aligned lower timeframe
  // may add support, but it must never erase a conflicting higher timeframe.
  // Keep the existing +3 / -4 policy while applying each side separately.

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
