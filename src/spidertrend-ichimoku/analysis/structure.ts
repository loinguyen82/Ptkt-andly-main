import type { Candle, ConfluenceLevel, Timeframe } from "../types.js";
import { makeId } from "../utils/id.js";

export interface PivotConfig {
  leftBars: number;
  rightBars: number;
  maxLevels: number;
  zoneAtrFactor: number;
}

export const DEFAULT_PIVOT_CONFIG: PivotConfig = {
  leftBars: 3,
  rightBars: 3,
  maxLevels: 30,
  zoneAtrFactor: 0.04,
};

interface PivotPoint {
  index: number;
  price: number;
  type: "HIGH" | "LOW";
  strength: number;
}

function validatePivotConfig(config: PivotConfig): void {
  if (
    !Number.isInteger(config.leftBars) ||
    !Number.isInteger(config.rightBars) ||
    config.leftBars < 0 ||
    config.rightBars < 0 ||
    config.leftBars + config.rightBars === 0
  ) {
    throw new Error("Pivot windows must contain at least one non-negative integer side");
  }
  if (!Number.isInteger(config.maxLevels) || config.maxLevels <= 0) throw new Error("Pivot maxLevels must be positive");
  if (!Number.isFinite(config.zoneAtrFactor) || config.zoneAtrFactor < 0) throw new Error("Pivot zoneAtrFactor must be non-negative");
}

export function detectConfirmedPivots(
  candles: Candle[],
  config: PivotConfig = DEFAULT_PIVOT_CONFIG,
): PivotPoint[] {
  validatePivotConfig(config);
  const points: PivotPoint[] = [];
  const lastConfirmable = candles.length - 1 - config.rightBars;

  for (let i = config.leftBars; i <= lastConfirmable; i += 1) {
    const candle = candles[i]!;
    let highPivot = true;
    let lowPivot = true;
    for (let j = i - config.leftBars; j <= i + config.rightBars; j += 1) {
      if (j === i) continue;
      const other = candles[j]!;
      if (other.high >= candle.high) highPivot = false;
      if (other.low <= candle.low) lowPivot = false;
    }
    if (highPivot) {
      const prominence = Math.max(...candles.slice(i - config.leftBars, i + config.rightBars + 1).map(c => candle.high - c.low));
      points.push({ index: i, price: candle.high, type: "HIGH", strength: Math.min(15, 6 + prominence / Math.max(candle.high * 0.001, 1e-9)) });
    }
    if (lowPivot) {
      const prominence = Math.max(...candles.slice(i - config.leftBars, i + config.rightBars + 1).map(c => c.high - candle.low));
      points.push({ index: i, price: candle.low, type: "LOW", strength: Math.min(15, 6 + prominence / Math.max(candle.low * 0.001, 1e-9)) });
    }
  }

  return points.slice(-config.maxLevels);
}

export function buildPivotConfluenceLevels(
  candles: Candle[],
  atr: number,
  timeframe: Timeframe,
  config: PivotConfig = DEFAULT_PIVOT_CONFIG,
): ConfluenceLevel[] {
  const width = Math.max(atr * config.zoneAtrFactor, 0);
  return detectConfirmedPivots(candles, config).map(point => ({
    id: makeId("pivot", candles[0]?.symbol ?? "unknown", timeframe, point.type, point.index),
    source: "PIVOT",
    family: "STRUCTURE",
    priceMin: point.price - width,
    priceMax: point.price + width,
    strength: point.strength,
    timeframe,
    label: point.type === "HIGH" ? "Pivot high" : "Pivot low",
    metadata: { index: point.index, confirmed: true },
  }));
}

export function buildRangeLevels(
  candles: Candle[],
  timeframe: Timeframe,
  lookback = 50,
): ConfluenceLevel[] {
  if (candles.length === 0) return [];
  if (!Number.isInteger(lookback) || lookback <= 0) throw new Error("Range lookback must be a positive integer");
  const window = candles.slice(Math.max(0, candles.length - lookback));
  const high = Math.max(...window.map(c => c.high));
  const low = Math.min(...window.map(c => c.low));
  return [
    {
      id: makeId("range", candles[0]!.symbol, timeframe, "high"),
      source: "SESSION_LEVEL",
      family: "STRUCTURE",
      priceMin: high,
      priceMax: high,
      strength: 9,
      timeframe,
      label: `${lookback}-bar range high`,
    },
    {
      id: makeId("range", candles[0]!.symbol, timeframe, "low"),
      source: "SESSION_LEVEL",
      family: "STRUCTURE",
      priceMin: low,
      priceMax: low,
      strength: 9,
      timeframe,
      label: `${lookback}-bar range low`,
    },
  ];
}
