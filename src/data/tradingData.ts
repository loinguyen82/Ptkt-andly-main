import type {
  BinanceFuturesContract,
  BinanceFuturesKline,
  BinanceFuturesTicker,
} from "@/api/binanceFutures";

export interface CandleData {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TradingPair {
  apiSymbol: string;
  symbol: string;
  name: string;
  baseAsset: string;
  quoteAsset: string;
  currentPrice: number;
  buyPrice: number;
  sellPrice: number;
  bullish: number;
  bearish: number;
  signal: "Long" | "Short" | "Neutral";
}

export const tradingPairs: TradingPair[] = [
  {
    apiSymbol: "BTCUSDT",
    symbol: "BTC/USDT",
    name: "Bitcoin",
    baseAsset: "BTC",
    quoteAsset: "USDT",
    currentPrice: 66047.63,
    buyPrice: 66047.63,
    sellPrice: 67226.57,
    bullish: 71,
    bearish: 29,
    signal: "Short",
  },
  {
    apiSymbol: "ETHUSDT",
    symbol: "ETH/USDT",
    name: "Ethereum",
    baseAsset: "ETH",
    quoteAsset: "USDT",
    currentPrice: 3456.78,
    buyPrice: 3456.78,
    sellPrice: 3520,
    bullish: 62,
    bearish: 38,
    signal: "Long",
  },
  {
    apiSymbol: "BNBUSDT",
    symbol: "BNB/USDT",
    name: "Binance Coin",
    baseAsset: "BNB",
    quoteAsset: "USDT",
    currentPrice: 598.45,
    buyPrice: 598.45,
    sellPrice: 612.3,
    bullish: 55,
    bearish: 45,
    signal: "Neutral",
  },
  {
    apiSymbol: "XRPUSDT",
    symbol: "XRP/USDT",
    name: "Ripple",
    baseAsset: "XRP",
    quoteAsset: "USDT",
    currentPrice: 2.3456,
    buyPrice: 2.3456,
    sellPrice: 2.41,
    bullish: 68,
    bearish: 32,
    signal: "Long",
  },
];

export const timeframes = ["1M", "5M", "15M", "30M", "1H", "2H", "4H", "6H", "8H", "12H", "1D", "1W"] as const;
export type Timeframe = (typeof timeframes)[number];

export const binanceIntervalByTimeframe: Record<Timeframe, string> = {
  "1M": "1m",
  "5M": "5m",
  "15M": "15m",
  "30M": "30m",
  "1H": "1h",
  "2H": "2h",
  "4H": "4h",
  "6H": "6h",
  "8H": "8h",
  "12H": "12h",
  "1D": "1d",
  "1W": "1w",
};

function priceDigits(value: number): number {
  if (Math.abs(value) < 0.001) return 8;
  if (Math.abs(value) < 1) return 6;
  if (Math.abs(value) < 10) return 4;
  if (Math.abs(value) < 100) return 3;
  return 2;
}

function roundMarketPrice(value: number, referencePrice: number): number {
  return Number(value.toFixed(priceDigits(referencePrice)));
}

export function contractFromTradingPair(
  pair: TradingPair,
): BinanceFuturesContract {
  return {
    apiSymbol: pair.apiSymbol,
    displaySymbol: pair.symbol,
    pair: pair.apiSymbol,
    baseAsset: pair.baseAsset,
    quoteAsset: pair.quoteAsset,
    marginAsset: pair.quoteAsset,
    contractType: "PERPETUAL",
    status: "TRADING",
    onboardDate: 0,
    pricePrecision: priceDigits(pair.currentPrice),
    quantityPrecision: 8,
    tickSize: 10 ** -priceDigits(pair.currentPrice),
  };
}

export function candlesFromFuturesKlines(
  klines: readonly BinanceFuturesKline[],
): CandleData[] {
  const formatter = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });

  return klines.map((kline) => ({
    time: formatter.format(new Date(kline.openTime)).replace(",", ""),
    open: kline.open,
    high: kline.high,
    low: kline.low,
    close: kline.close,
    volume: kline.volume,
  }));
}

export function tradingPairFromFuturesMarket(
  contract: BinanceFuturesContract,
  ticker: BinanceFuturesTicker | undefined,
  klines: readonly BinanceFuturesKline[],
): TradingPair {
  const latestClosedPrice = klines.at(-1)?.close;
  const currentPrice = ticker?.lastPrice ?? latestClosedPrice;

  if (!currentPrice || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    throw new Error(`Không có giá hợp lệ cho ${contract.displaySymbol}.`);
  }

  const recent = klines.slice(-24);
  const recentHigh =
    recent.length > 0
      ? Math.max(...recent.map((candle) => candle.high))
      : ticker?.highPrice ?? currentPrice * 1.01;
  const recentLow =
    recent.length > 0
      ? Math.min(...recent.map((candle) => candle.low))
      : ticker?.lowPrice ?? currentPrice * 0.99;
  const changePercent = ticker?.priceChangePercent ?? 0;
  const bullish = Math.round(
    Math.min(85, Math.max(15, 50 + changePercent * 2)),
  );
  const bearish = 100 - bullish;

  return {
    apiSymbol: contract.apiSymbol,
    symbol: contract.displaySymbol,
    name: `${contract.baseAsset} Perpetual · ${contract.quoteAsset}`,
    baseAsset: contract.baseAsset,
    quoteAsset: contract.quoteAsset,
    currentPrice: roundMarketPrice(currentPrice, currentPrice),
    buyPrice: roundMarketPrice(
      Math.min(currentPrice * 0.995, recentLow),
      currentPrice,
    ),
    sellPrice: roundMarketPrice(
      Math.max(currentPrice * 1.005, recentHigh),
      currentPrice,
    ),
    bullish,
    bearish,
    signal:
      bullish >= 55 ? "Long" : bearish >= 55 ? "Short" : "Neutral",
  };
}
