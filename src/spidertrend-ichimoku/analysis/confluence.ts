import type {
  Bias,
  Candle,
  ConfluenceLevel,
  IchimokuFeatures,
  IchimokuSeries,
  NumberSeries,
  Timeframe,
} from "../types.js";
import { makeId } from "../utils/id.js";

export interface InternalConfluenceConfig {
  flatBarsThreshold: number;
  includeTenkan: boolean;
  includeKijun: boolean;
  includeCurrentKumo: boolean;
  includeFutureKumo: boolean;
}

export const DEFAULT_INTERNAL_CONFLUENCE_CONFIG: InternalConfluenceConfig = {
  flatBarsThreshold: 3,
  includeTenkan: true,
  includeKijun: true,
  includeCurrentKumo: true,
  includeFutureKumo: true,
};

function pointLevel(args: {
  label: string;
  price: number;
  strength: number;
  timeframe: Timeframe;
  metadata?: Record<string, unknown>;
}): ConfluenceLevel {
  return {
    id: makeId("level", args.label, args.timeframe),
    source: "ICHIMOKU",
    family: "ICHIMOKU",
    priceMin: args.price,
    priceMax: args.price,
    strength: args.strength,
    timeframe: args.timeframe,
    label: args.label,
    metadata: args.metadata,
  };
}

function latest(series: NumberSeries, index: number): number | undefined {
  return index >= 0 ? series[index] : undefined;
}

export function buildIchimokuConfluenceLevels(
  candles: Candle[],
  ichimoku: IchimokuSeries,
  features: IchimokuFeatures,
  config: InternalConfluenceConfig = DEFAULT_INTERNAL_CONFLUENCE_CONFIG,
): ConfluenceLevel[] {
  const index = candles.length - 1;
  if (index < 0) return [];
  const timeframe = candles[index]!.timeframe;
  const levels: ConfluenceLevel[] = [];

  const tenkan = latest(ichimoku.tenkanRaw, index);
  const kijun = latest(ichimoku.kijunRaw, index);
  const spanA = latest(ichimoku.currentSpanA, index);
  const spanB = latest(ichimoku.currentSpanB, index);
  const futureA = latest(ichimoku.futureSpanA, index);
  const futureB = latest(ichimoku.futureSpanB, index);

  if (config.includeTenkan && tenkan !== undefined) {
    levels.push(pointLevel({
      label: features.tenkanFlatBars >= config.flatBarsThreshold ? "Flat Tenkan" : "Tenkan",
      price: tenkan,
      strength: features.tenkanFlatBars >= config.flatBarsThreshold ? 6 : 4,
      timeframe,
      metadata: { flatBars: features.tenkanFlatBars },
    }));
  }

  if (config.includeKijun && kijun !== undefined) {
    levels.push(pointLevel({
      label: features.kijunFlatBars >= config.flatBarsThreshold ? "Flat Kijun" : "Kijun",
      price: kijun,
      strength: features.kijunFlatBars >= config.flatBarsThreshold ? 10 : 7,
      timeframe,
      metadata: { flatBars: features.kijunFlatBars },
    }));
  }

  if (config.includeCurrentKumo && spanA !== undefined) {
    levels.push(pointLevel({
      label: features.spanAFlatBars >= config.flatBarsThreshold ? "Flat Current Senkou A" : "Current Senkou A",
      price: spanA,
      strength: features.spanAFlatBars >= config.flatBarsThreshold ? 9 : 6,
      timeframe,
      metadata: { flatBars: features.spanAFlatBars },
    }));
  }

  if (config.includeCurrentKumo && spanB !== undefined) {
    levels.push(pointLevel({
      label: features.spanBFlatBars >= config.flatBarsThreshold ? "Flat Current Senkou B" : "Current Senkou B",
      price: spanB,
      strength: features.spanBFlatBars >= config.flatBarsThreshold ? 11 : 7,
      timeframe,
      metadata: { flatBars: features.spanBFlatBars },
    }));
  }

  if (config.includeFutureKumo && futureA !== undefined) {
    levels.push(pointLevel({
      label: features.futureSpanAFlatBars >= config.flatBarsThreshold ? "Projected Flat Senkou A" : "Projected Senkou A",
      price: futureA,
      strength: features.futureSpanAFlatBars >= config.flatBarsThreshold ? 7 : 4,
      timeframe,
      metadata: { projected: true, flatBars: features.futureSpanAFlatBars },
    }));
  }

  if (config.includeFutureKumo && futureB !== undefined) {
    levels.push(pointLevel({
      label: features.futureSpanBFlatBars >= config.flatBarsThreshold ? "Projected Flat Senkou B" : "Projected Senkou B",
      price: futureB,
      strength: features.futureSpanBFlatBars >= config.flatBarsThreshold ? 8 : 5,
      timeframe,
      metadata: { projected: true, flatBars: features.futureSpanBFlatBars },
    }));
  }

  return levels;
}

export function filterLevelsForDirection(
  levels: ConfluenceLevel[],
  currentPrice: number,
  direction: Bias,
): ConfluenceLevel[] {
  if (direction === "BULLISH") return levels.filter(level => level.priceMax > currentPrice);
  if (direction === "BEARISH") return levels.filter(level => level.priceMin < currentPrice);
  return levels;
}
