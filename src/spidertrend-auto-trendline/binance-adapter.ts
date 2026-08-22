import type { BinanceFuturesKline } from "@/api/binanceFutures";

export type TrendlineDrawingInput = "WICK" | "BODY";

export function autoTrendlineCandle(
  kline: BinanceFuturesKline,
  drawingInput: TrendlineDrawingInput = "WICK",
  now = Date.now(),
): import("./types.js").Candle {
  return {
    time: kline.openTime,
    open: kline.open,
    high: drawingInput === "BODY" ? Math.max(kline.open, kline.close) : kline.high,
    low: drawingInput === "BODY" ? Math.min(kline.open, kline.close) : kline.low,
    close: kline.close,
    volume: kline.volume,
    // Explicit exchange finality wins. Compatibility inputs without
    // `isClosed` retain the prior, clock-based interpretation so callers with
    // complete historical REST pages still work; production parsing attaches
    // `isClosed` and applies its own close-safety margin at the boundary.
    closed: kline.isClosed === true || (kline.isClosed === undefined && kline.closeTime < now),
  };
}
