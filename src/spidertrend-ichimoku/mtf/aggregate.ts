import type { Candle, Timeframe } from "../types.js";
import { timeframeToMs } from "./timeframe.js";

export interface AggregationOptions {
  originMs?: number;
  includeIncomplete?: boolean;
}

export function aggregateCandles(
  candles: Candle[],
  targetTimeframe: Timeframe,
  options: AggregationOptions = {},
): Candle[] {
  if (candles.length === 0) return [];
  const interval = timeframeToMs(targetTimeframe);
  const sourceTimeframe = candles[0]!.timeframe;
  const sourceInterval = timeframeToMs(sourceTimeframe);
  if (interval < sourceInterval || interval % sourceInterval !== 0) {
    throw new Error("Target timeframe must be an integer multiple of the source timeframe");
  }
  if (options.originMs !== undefined && !Number.isFinite(options.originMs)) {
    throw new Error("Aggregation originMs must be finite");
  }
  const symbol = candles[0]!.symbol;
  candles.forEach((candle, index) => {
    if (candle.symbol !== symbol || candle.timeframe !== sourceTimeframe) {
      throw new Error("All source candles must share symbol and timeframe");
    }
    if (index > 0 && candle.openTime <= candles[index - 1]!.openTime) {
      throw new Error("Source candles must be strictly ordered by openTime");
    }
  });
  const origin = options.originMs ?? 0;
  const buckets = new Map<number, Candle[]>();

  for (const candle of candles) {
    const bucketOpen = Math.floor((candle.openTime - origin) / interval) * interval + origin;
    const list = buckets.get(bucketOpen) ?? [];
    list.push(candle);
    buckets.set(bucketOpen, list);
  }

  const output: Candle[] = [];
  for (const [openTime, bucket] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) {
    bucket.sort((a, b) => a.openTime - b.openTime);
    const closeExclusive = openTime + interval;
    const last = bucket[bucket.length - 1]!;
    const expectedCount = interval / sourceInterval;
    const hasContiguousCoverage =
      bucket.length === expectedCount &&
      bucket[0]!.openTime === openTime &&
      bucket.every((candle, index) =>
        candle.openTime === openTime + index * sourceInterval &&
        candle.closeTime >= candle.openTime + sourceInterval - 1,
      ) &&
      last.closeTime >= closeExclusive - 1;
    const isClosed = hasContiguousCoverage && bucket.every(c => c.isClosed);
    if (!isClosed && !options.includeIncomplete) continue;

    const hasVolume = bucket.some(candle => candle.volume !== undefined);

    output.push({
      symbol: bucket[0]!.symbol,
      timeframe: targetTimeframe,
      openTime,
      closeTime: closeExclusive - 1,
      open: bucket[0]!.open,
      high: Math.max(...bucket.map(c => c.high)),
      low: Math.min(...bucket.map(c => c.low)),
      close: last.close,
      volume: hasVolume ? bucket.reduce((sum, c) => sum + (c.volume ?? 0), 0) : undefined,
      isClosed,
    });
  }

  return output;
}
