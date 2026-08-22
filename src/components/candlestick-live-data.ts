import type { CandlestickData, UTCTimestamp } from "lightweight-charts";
import type { BinanceFuturesKline } from "@/api/binanceFutures";

type CandlestickSeriesWriter = {
  setData(data: CandlestickData<UTCTimestamp>[]): void;
  update(bar: CandlestickData<UTCTimestamp>): void;
};

function chartTime(timestamp: number): UTCTimestamp {
  return Math.floor(timestamp / 1_000) as UTCTimestamp;
}

function positive(value: number | undefined): value is number {
  return Number.isFinite(value) && value! > 0;
}

/**
 * Builds only the in-progress bar. A ticker update must never rewrite the
 * latest official closed candle when the running stream is unavailable.
 */
export function buildLiveCandlestickBar(
  previous: CandlestickData<UTCTimestamp> | undefined,
  running: BinanceFuturesKline | undefined,
  tickerPrice: number | undefined,
): CandlestickData<UTCTimestamp> | null {
  if (!running || !positive(running.open) || !positive(running.high) || !positive(running.low) || !positive(running.close)) return null;
  const time = chartTime(running.openTime);
  if (previous && time < previous.time) return null;

  const close = positive(tickerPrice) ? tickerPrice : running.close;
  const sameBar = previous?.time === time ? previous : undefined;
  const open = running.open;
  return {
    time,
    open,
    close,
    high: Math.max(sameBar?.high ?? -Infinity, running.high, close, open),
    low: Math.min(sameBar?.low ?? Infinity, running.low, close, open),
  };
}

/**
 * Replaces official chart history without dropping the in-progress candle.
 * lightweight-charts removes every bar that is not present in setData(), so
 * the live bar has to be restored in the same synchronous update.
 */
export function replaceClosedCandlestickSeriesData(
  series: CandlestickSeriesWriter,
  closed: CandlestickData<UTCTimestamp>[],
  running: BinanceFuturesKline | undefined,
  tickerPrice: number | undefined,
): CandlestickData<UTCTimestamp> | undefined {
  series.setData(closed);
  const live = buildLiveCandlestickBar(closed.at(-1), running, tickerPrice);
  if (live) series.update(live);
  return live ?? closed.at(-1);
}
