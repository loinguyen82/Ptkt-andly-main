import { matchesBinanceKlineInterval } from "@/api/binanceFutures";
import type {
  BinanceFuturesKline,
  BinanceFuturesTicker,
} from "@/api/binanceFutures";

const BINANCE_NUMERIC_STRING = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const BINANCE_STREAM_NAME = /^[a-z0-9!_@.-]+$/;
const BINANCE_FUTURES_MARKET_STREAM_BASE_URL = "wss://fstream.binance.com/market";

function normalizedStreamName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return normalized
    && BINANCE_STREAM_NAME.test(normalized)
    && !normalized.includes("..")
    ? normalized
    : undefined;
}

/**
 * Binance routes ticker and kline streams through `/market`. Keeping URL
 * construction here prevents one live-data consumer from silently retaining
 * the retired un-routed `/ws` endpoint.
 */
export function binanceFuturesMarketRawStreamUrl(stream: string): string | undefined {
  const normalized = normalizedStreamName(stream);
  return normalized ? `${BINANCE_FUTURES_MARKET_STREAM_BASE_URL}/ws/${normalized}` : undefined;
}

export function binanceFuturesMarketCombinedStreamUrl(streams: readonly string[]): string | undefined {
  const normalized = [...new Set(streams
    .map(normalizedStreamName)
    .filter((stream): stream is string => stream !== undefined))]
    .sort();
  return normalized.length > 0
    ? `${BINANCE_FUTURES_MARKET_STREAM_BASE_URL}/stream?streams=${normalized.join("/")}`
    : undefined;
}

function finiteStreamNumber(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && (
    value.trim() === ""
    || !BINANCE_NUMERIC_STRING.test(value.trim())
  )) return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Parses both a raw Binance ticker event and the `{ stream, data }` envelope
 * used by a combined stream. Keeping this at the market boundary means every
 * live consumer applies the same numeric and OHLC range checks.
 */
export function parseBinanceTickerEvent(
  payload: unknown,
  expectedApiSymbol?: string,
): BinanceFuturesTicker | null {
  let parsed: unknown = payload;
  if (typeof payload === "string") {
    try {
      parsed = JSON.parse(payload) as unknown;
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== "object") return null;
  const root = parsed as Record<string, unknown>;
  const event = root.data && typeof root.data === "object"
    ? root.data as Record<string, unknown>
    : root;
  const symbol = typeof event.s === "string" ? event.s.toUpperCase() : "";
  const lastPrice = finiteStreamNumber(event.c);
  const priceChangePercent = finiteStreamNumber(event.P);
  const highPrice = finiteStreamNumber(event.h);
  const lowPrice = finiteStreamNumber(event.l);
  const quoteVolume = finiteStreamNumber(event.q);

  if (
    (expectedApiSymbol && symbol !== expectedApiSymbol.toUpperCase())
    || !symbol
    || lastPrice === undefined
    || lastPrice <= 0
    || priceChangePercent === undefined
    || highPrice === undefined
    || highPrice <= 0
    || lowPrice === undefined
    || lowPrice <= 0
    || highPrice < Math.max(lastPrice, lowPrice)
    || lowPrice > Math.min(lastPrice, highPrice)
    || quoteVolume === undefined
    || quoteVolume < 0
  ) return null;

  return {
    apiSymbol: symbol,
    lastPrice,
    priceChangePercent,
    highPrice,
    lowPrice,
    quoteVolume,
  };
}

export function parseBinanceTickerStream(
  apiSymbol: string,
  payload: unknown,
): BinanceFuturesTicker | null {
  return parseBinanceTickerEvent(payload, apiSymbol);
}

export function parseBinanceKlineStream(
  apiSymbol: string,
  interval: string,
  payload: unknown,
): BinanceFuturesKline | null {
  let parsed: unknown = payload;
  if (typeof payload === "string") {
    try { parsed = JSON.parse(payload) as unknown; } catch { return null; }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const root = parsed as Record<string, unknown>;
  const event = root.k && typeof root.k === "object" ? root.k as Record<string, unknown> : null;
  if (!event || String(event.s).toUpperCase() !== apiSymbol.toUpperCase() || event.i !== interval) return null;
  const openTime = finiteStreamNumber(event.t); const closeTime = finiteStreamNumber(event.T);
  const open = finiteStreamNumber(event.o); const high = finiteStreamNumber(event.h); const low = finiteStreamNumber(event.l);
  const close = finiteStreamNumber(event.c); const volume = finiteStreamNumber(event.v);
  if (
    openTime === undefined
    || closeTime === undefined
    || open === undefined
    || high === undefined
    || low === undefined
    || close === undefined
    || volume === undefined
    || !Number.isSafeInteger(openTime)
    || !Number.isSafeInteger(closeTime)
    || openTime < 0
    || closeTime <= openTime
    || !matchesBinanceKlineInterval(interval, openTime, closeTime)
    || open <= 0
    || high <= 0
    || low <= 0
    || close <= 0
    || volume < 0
    || high < Math.max(open, close, low)
    || low > Math.min(open, close, high)
    || typeof event.x !== "boolean"
  ) return null;
  return { openTime, closeTime, open, high, low, close, volume, isClosed: event.x };
}
