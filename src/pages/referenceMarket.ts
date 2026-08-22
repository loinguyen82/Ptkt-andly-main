import type { BinanceFuturesKline } from "@/api/binanceFutures";

export {
  parseBinanceKlineStream,
  parseBinanceTickerEvent,
  parseBinanceTickerStream,
} from "@/features/market/binance-stream";

export function calculateRsi(
  klines: readonly BinanceFuturesKline[],
  period = 14,
) {
  if (klines.length < period + 1) return null;
  const closes = klines.slice(-(period + 1)).map((kline) => kline.close);
  let gains = 0;
  let losses = 0;

  for (let index = 1; index < closes.length; index += 1) {
    const change = closes[index] - closes[index - 1];
    if (change >= 0) gains += change;
    else losses += Math.abs(change);
  }

  if (losses === 0) return 100;
  return 100 - 100 / (1 + gains / losses);
}

function calculateEma(values: readonly number[], period: number) {
  if (values.length < period) return null;
  const multiplier = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;

  for (const value of values.slice(period)) {
    ema = (value - ema) * multiplier + ema;
  }
  return ema;
}

export function calculateMacd(klines: readonly BinanceFuturesKline[]) {
  const closes = klines.map((kline) => kline.close);
  const fast = calculateEma(closes, 12);
  const slow = calculateEma(closes, 26);
  if (fast === null || slow === null) return null;
  return fast - slow;
}
