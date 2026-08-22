import type { Bias, ConfluenceLevel, PathSegment, TargetZone } from "../types.js";
import { clamp } from "../utils/numeric.js";

export interface PathConfig {
  binAtrFactor: number;
}

export const DEFAULT_PATH_CONFIG: PathConfig = {
  binAtrFactor: 0.15,
};

function overlap(level: ConfluenceLevel, min: number, max: number): boolean {
  return level.priceMax >= min && level.priceMin <= max;
}

export function buildFuturePath(
  currentPrice: number,
  targets: TargetZone[],
  levels: ConfluenceLevel[],
  atr: number,
  direction: Bias,
  config: PathConfig = DEFAULT_PATH_CONFIG,
): PathSegment[] {
  if (direction === "NEUTRAL" || targets.length === 0) return [];
  const endpoints = [currentPrice, ...targets.map(target => target.representativePrice)];
  const segments: PathSegment[] = [];
  const binSize = Math.max(atr * config.binAtrFactor, currentPrice * 0.0002);

  for (let i = 0; i < endpoints.length - 1; i += 1) {
    const from = endpoints[i]!;
    const to = endpoints[i + 1]!;
    const min = Math.min(from, to);
    const max = Math.max(from, to);
    const obstacles = levels.filter(level => overlap(level, min, max));
    const distance = Math.abs(to - from);
    const bins = Math.max(1, Math.ceil(distance / binSize));
    const weighted = obstacles.reduce((sum, level) => sum + level.strength, 0);
    const density = clamp(weighted / bins, 0, 100);
    const target = targets[i];

    segments.push({
      fromPrice: from,
      toPrice: to,
      obstacleDensity: Math.round(density),
      expectedSpeed: density < 18 ? "FAST" : density > 45 ? "SLOW" : "NORMAL",
      obstacles,
      likelyBehavior:
        target && target.resistanceScore >= 65
          ? "REACTION"
          : density < 18
            ? "IMPULSE"
            : density > 45
              ? "CONSOLIDATION"
              : i === 0
                ? "RETEST"
                : "BREAKOUT_TEST",
    });
  }
  return segments;
}
