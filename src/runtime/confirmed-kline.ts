import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { isFiniteCandle, type Candle } from "@/core/types";

/**
 * Converts exchange klines into the closed, chronological candle stream that
 * may be published as an official engine input. An explicit exchange-final
 * marker is still bounded by the requested as-of cutoff; only legacy rows
 * with no finality field use the supplied cutoff as a compatibility fallback.
 */
export function confirmedCandlesFromKlines(
  klines: readonly BinanceFuturesKline[],
  asOfTime = Date.now(),
): readonly Candle[] {
  if (!Number.isFinite(asOfTime)) throw new Error("Invalid confirmed-candle cutoff");

  const candles = new Map<number, Candle>();
  for (const kline of klines) {
    const closedAtCutoff = (kline.isClosed === true && kline.closeTime <= asOfTime)
      || (kline.isClosed === undefined && kline.closeTime < asOfTime);
    if (!closedAtCutoff) continue;

    const candle: Candle = {
      openTime: kline.openTime,
      closeTime: kline.closeTime,
      open: kline.open,
      high: kline.high,
      low: kline.low,
      close: kline.close,
      volume: kline.volume,
      closed: true,
    };
    if (!isFiniteCandle(candle)) throw new Error("Invalid confirmed kline");
    if (candles.has(candle.openTime)) throw new Error("Duplicate confirmed kline open time");
    candles.set(candle.openTime, candle);
  }

  return [...candles.values()].sort((left, right) => left.openTime - right.openTime);
}
