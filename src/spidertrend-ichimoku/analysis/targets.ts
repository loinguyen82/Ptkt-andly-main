import type { Bias, ConfluenceLevel, TargetZone } from "../types.js";
import { clamp, percentChange } from "../utils/numeric.js";
import { makeId } from "../utils/id.js";

export interface TargetConfig {
  clusterAtrFactor: number;
  clusterPercentFactor: number;
  clusterTicks: number;
  tickSize: number;
  maxTargets: number;

  /** Một cluster nhỏ hơn toàn bộ ngưỡng này không được gọi là target. */
  minimumTargetPercent: number;
  minimumTargetAtr: number;
  minimumTargetFamilies: number;
  hardMinimumTargetPercent: number;

  /** Cluster cực gần và ít hợp lưu sẽ bị bỏ hoàn toàn thay vì tạo target 0.01%. */
  minimumCheckpointPercent: number;
  minimumCheckpointAtr: number;
}

export const DEFAULT_TARGET_CONFIG: TargetConfig = {
  clusterAtrFactor: 0.1,
  clusterPercentFactor: 0.001,
  clusterTicks: 5,
  tickSize: 0.01,
  maxTargets: 4,
  minimumTargetPercent: 0.2,
  minimumTargetAtr: 0.35,
  minimumTargetFamilies: 2,
  hardMinimumTargetPercent: 0.05,
  minimumCheckpointPercent: 0.05,
  minimumCheckpointAtr: 0.1,
};

interface LevelCluster {
  levels: ConfluenceLevel[];
  min: number;
  max: number;
}

function clusterLevels(
  levels: ConfluenceLevel[],
  tolerance: number,
  direction: Bias,
): LevelCluster[] {
  const sorted = [...levels].sort((a, b) => {
    const av = (a.priceMin + a.priceMax) / 2;
    const bv = (b.priceMin + b.priceMax) / 2;
    return direction === "BEARISH" ? bv - av : av - bv;
  });
  const clusters: LevelCluster[] = [];

  for (const level of sorted) {
    const midpoint = (level.priceMin + level.priceMax) / 2;
    const last = clusters[clusters.length - 1];
    if (!last) {
      clusters.push({ levels: [level], min: level.priceMin, max: level.priceMax });
      continue;
    }
    const lastMid = (last.min + last.max) / 2;
    const overlaps = level.priceMin <= last.max + tolerance && level.priceMax >= last.min - tolerance;
    if (Math.abs(midpoint - lastMid) <= tolerance || overlaps) {
      last.levels.push(level);
      last.min = Math.min(last.min, level.priceMin);
      last.max = Math.max(last.max, level.priceMax);
    } else {
      clusters.push({ levels: [level], min: level.priceMin, max: level.priceMax });
    }
  }
  return clusters;
}

function strongestLevelByKey(
  levels: readonly ConfluenceLevel[],
  keyOf: (level: ConfluenceLevel) => string,
): ConfluenceLevel[] {
  const strongest = new Map<string, ConfluenceLevel>();
  for (const level of levels) {
    const key = keyOf(level);
    const current = strongest.get(key);
    if (!current
      || level.strength > current.strength
      || (level.strength === current.strength && level.id.localeCompare(current.id) < 0)) {
      strongest.set(key, level);
    }
  }
  return [...strongest.values()];
}

function strongestLevelPerSource(levels: readonly ConfluenceLevel[]): ConfluenceLevel[] {
  return strongestLevelByKey(levels, (level) => level.source);
}

function strongestLevelPerFamily(levels: readonly ConfluenceLevel[]): ConfluenceLevel[] {
  return strongestLevelByKey(strongestLevelPerSource(levels), (level) => level.family);
}

function scoreCluster(
  cluster: LevelCluster,
  currentPrice: number,
  atr: number,
  direction: Bias,
): Omit<TargetZone, "id" | "rank" | "direction"> {
  const representativePrice = (cluster.min + cluster.max) / 2;
  // Multiple levels from one source are correlated, and different sources in
  // one family (for example Pivot + Trendline + Fib geometry) are still not
  // independent evidence. Preserve all members for explanation, but let only
  // the strongest source and strongest family representative affect strength.
  const familyLevels = strongestLevelPerFamily(cluster.levels);
  const familyCount = familyLevels.length;
  const rawStrength = familyLevels.reduce((sum, level) => sum + level.strength, 0);
  const distanceAtr = atr > 0 ? Math.abs(representativePrice - currentPrice) / atr : 0;
  const diversityBonus = familyCount * 6;

  const attractionScore = clamp(rawStrength + diversityBonus + Math.max(0, 15 - distanceAtr * 3), 0, 100);
  const resistanceScore = clamp(rawStrength * 0.8 + familyCount * 5 + diversityBonus, 0, 100);
  const reachabilityScore = clamp(100 - distanceAtr * 12 - resistanceScore * 0.25 + attractionScore * 0.25, 0, 100);
  const breakScore = clamp(75 - resistanceScore * 0.55 + Math.max(0, 15 - distanceAtr * 2), 0, 100);

  const pMin = percentChange(currentPrice, cluster.min);
  const pMid = percentChange(currentPrice, representativePrice);
  const pMax = percentChange(currentPrice, cluster.max);
  const orderedPercent = direction === "BEARISH"
    ? [Math.abs(pMax), Math.abs(pMid), Math.abs(pMin)]
    : [pMin, pMid, pMax];

  return {
    priceMin: cluster.min,
    priceMax: cluster.max,
    representativePrice,
    distancePercentMin: orderedPercent[0]!,
    distancePercentMid: orderedPercent[1]!,
    distancePercentMax: orderedPercent[2]!,
    distanceAtr,
    confluences: cluster.levels,
    attractionScore: Math.round(attractionScore),
    resistanceScore: Math.round(resistanceScore),
    reachabilityScore: Math.round(reachabilityScore),
    breakScore: Math.round(breakScore),
  };
}

function clusterClass(
  scored: Omit<TargetZone, "id" | "rank" | "direction">,
  config: TargetConfig,
): "DROP" | "CHECKPOINT" | "TARGET" {
  const percent = Math.abs(scored.distancePercentMid);
  const familyCount = strongestLevelPerFamily(scored.confluences).length;

  const distanceQualified =
    percent >= config.minimumTargetPercent ||
    scored.distanceAtr >= config.minimumTargetAtr;
  const importantZoneQualified =
    familyCount >= config.minimumTargetFamilies &&
    (percent >= config.minimumCheckpointPercent || scored.distanceAtr >= config.minimumCheckpointAtr);
  const meaningfulTarget =
    percent >= config.hardMinimumTargetPercent &&
    (distanceQualified || importantZoneQualified);

  if (meaningfulTarget) return "TARGET";

  const meaningfulCheckpoint =
    percent >= config.minimumCheckpointPercent ||
    scored.distanceAtr >= config.minimumCheckpointAtr ||
    familyCount >= 2;

  return meaningfulCheckpoint ? "CHECKPOINT" : "DROP";
}

export function buildTargetZones(args: {
  currentPrice: number;
  direction: Bias;
  levels: ConfluenceLevel[];
  atr: number;
  config?: TargetConfig;
}): TargetZone[] {
  const config = args.config ?? DEFAULT_TARGET_CONFIG;
  if (args.direction === "NEUTRAL") return [];
  if (!Number.isFinite(args.currentPrice) || args.currentPrice <= 0) throw new Error("currentPrice must be positive");
  if (!Number.isFinite(args.atr) || args.atr < 0) throw new Error("ATR must be a non-negative finite number");
  if (!Number.isFinite(config.tickSize) || config.tickSize <= 0) throw new Error("Target tickSize must be positive");

  const directional = args.levels.filter(level =>
    args.direction === "BULLISH"
      ? level.priceMin > args.currentPrice
      : level.priceMax < args.currentPrice,
  );

  const tolerance = Math.max(
    args.atr * config.clusterAtrFactor,
    args.currentPrice * config.clusterPercentFactor,
    config.tickSize * config.clusterTicks,
  );

  const scored = clusterLevels(directional, tolerance, args.direction)
    .map(cluster => scoreCluster(cluster, args.currentPrice, args.atr, args.direction))
    .map(item => ({ item, kind: clusterClass(item, config) }))
    .filter(entry => entry.kind !== "DROP");

  const output: TargetZone[] = [];
  let targetIndex = 0;

  for (const [index, entry] of scored.entries()) {
    if (output.length >= config.maxTargets) break;

    let rank: TargetZone["rank"];
    if (entry.kind === "CHECKPOINT") {
      // Chỉ giữ tối đa checkpoint gần đầu tiên. Các mức cực gần còn lại gây nhiễu UI.
      if (output.some(target => target.rank === "CHECKPOINT")) continue;
      rank = "CHECKPOINT";
    } else {
      rank = (["X", "Y", "Z"] as const)[targetIndex] ?? "Z";
      targetIndex += 1;
    }

    output.push({
      id: makeId("target", args.direction, index, rank),
      rank,
      direction: args.direction,
      ...entry.item,
    });
  }

  return output;
}
