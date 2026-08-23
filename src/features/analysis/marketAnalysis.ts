import type { BinanceFuturesContract, BinanceFuturesKline, BinanceFuturesTicker } from "@/api/binanceFutures";
import type { TradingPair } from "@/data/tradingData";

export function formatPrice(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return "—";
  const digits = Math.abs(value) < 10 ? 4 : 2;
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatDateTime(value: number | undefined) {
  if (!value || !Number.isFinite(value)) return "—";
  return new Date(value).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
}

export function placeholderPair(contract: BinanceFuturesContract, fallback: TradingPair): TradingPair {
  return { ...fallback, apiSymbol: contract.apiSymbol, symbol: contract.displaySymbol, name: `${contract.baseAsset} Perpetual · ${contract.quoteAsset}`, baseAsset: contract.baseAsset, quoteAsset: contract.quoteAsset, currentPrice: 0, buyPrice: 0, sellPrice: 0, bullish: 50, bearish: 50, signal: "Neutral" };
}

export function selectedMarketPair(marketPair: TradingPair | null, contract: BinanceFuturesContract, ticker: BinanceFuturesTicker | undefined, fallback: TradingPair): TradingPair {
  // Once the official market snapshot exists, its currentPrice is the latest
  // confirmed close used by analysis. Live ticker prices are delivered through
  // the external live-market lane and must not silently repaint engine inputs.
  if (marketPair) return marketPair;
  const pair = placeholderPair(contract, fallback);
  return ticker?.apiSymbol === contract.apiSymbol ? { ...pair, currentPrice: ticker.lastPrice } : pair;
}

export function classifyRsi(rsi: number | null) {
  if (rsi === null) return "—";
  if (rsi >= 70) return "Lực mua đang cao";
  if (rsi <= 30) return "Lực bán đang cao";
  return "Đang cân bằng";
}

export function averageVolume(klines: readonly BinanceFuturesKline[]) {
  const recent = klines.slice(-20);
  return recent.length ? recent.reduce((total, candle) => total + candle.volume, 0) / recent.length : undefined;
}

export function marketTrend(pair: TradingPair) {
  return pair.bullish > 55 ? "Tăng" : pair.bearish > 55 ? "Giảm" : "Đi ngang";
}
