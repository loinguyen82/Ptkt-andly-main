import type { Candle as SpiderCandle, Timeframe } from "@/spidertrend-ichimoku/types";
import type { BinanceFuturesKline } from "@/api/binanceFutures";
export function spiderCandleFromBinance(kline: BinanceFuturesKline, symbol: string, timeframe: Timeframe, now = Date.now()): SpiderCandle {
  // The market boundary has already established finality. The optional
  // `now` cutoff is only used to prevent an as-of MTF seed from reading a
  // confirmed bar that belongs after its primary timeframe cutoff.
  const isClosed = kline.isClosed === true && kline.closeTime <= now;
  return { symbol, timeframe, openTime: kline.openTime, closeTime: kline.closeTime, open: kline.open, high: kline.high, low: kline.low, close: kline.close, volume: kline.volume, isClosed };
}
