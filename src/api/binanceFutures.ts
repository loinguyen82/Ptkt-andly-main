import { resolveRuntimeProxyPath } from "../runtime-proxy-path";

export interface BinanceFuturesContract {
  apiSymbol: string;
  displaySymbol: string;
  pair: string;
  baseAsset: string;
  quoteAsset: string;
  marginAsset: string;
  contractType: "PERPETUAL" | "TRADIFI_PERPETUAL";
  status: "TRADING";
  onboardDate: number;
  pricePrecision: number;
  quantityPrecision: number;
  tickSize: number;
}

export interface BinanceFuturesTicker {
  apiSymbol: string;
  lastPrice: number;
  priceChangePercent: number;
  highPrice: number;
  lowPrice: number;
  quoteVolume: number;
}

export interface BinanceFuturesPremiumIndex {
  apiSymbol: string;
  markPrice: number;
  indexPrice: number;
  lastFundingRate: number;
  nextFundingTime: number;
  timestamp: number;
}

export interface BinanceFuturesOpenInterest {
  apiSymbol: string;
  openInterest: number;
  timestamp: number;
}

export interface BinanceFuturesLongShortRatio {
  apiSymbol: string;
  longAccount: number;
  shortAccount: number;
  longShortRatio: number;
  timestamp: number;
}

export interface BinanceFuturesOpenInterestStat {
  apiSymbol: string;
  sumOpenInterest: number;
  sumOpenInterestValue: number;
  timestamp: number;
}

export interface BinanceFuturesTakerBuySell {
  apiSymbol: string;
  buySellRatio: number;
  buyVolume: number;
  sellVolume: number;
  timestamp: number;
}

export interface BinanceFuturesFundingRate {
  apiSymbol: string;
  fundingRate: number;
  fundingTime: number;
  markPrice?: number;
}

export interface BinanceFuturesKline {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isClosed?: boolean;
}

export interface FuturesKlineParseDiagnostics {
  inputRows: number;
  acceptedRows: number;
  malformedRows: number;
  openRows: number;
  duplicateRows: number;
}

export interface FuturesKlineParseResult {
  klines: BinanceFuturesKline[];
  diagnostics: FuturesKlineParseDiagnostics;
}

interface ExchangeInfoSymbol {
  symbol?: unknown;
  pair?: unknown;
  contractType?: unknown;
  status?: unknown;
  baseAsset?: unknown;
  quoteAsset?: unknown;
  marginAsset?: unknown;
  onboardDate?: unknown;
  pricePrecision?: unknown;
  quantityPrecision?: unknown;
  filters?: unknown;
}

interface ExchangeInfoResponse {
  symbols?: unknown;
}

export interface FuturesRequestOptions {
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  baseUrl?: string;
  /** Per-attempt deadline. A failed proxy attempt can still fall back directly. */
  timeoutMs?: number;
}

export interface FuturesKlineParseOptions {
  now?: number;
  closedOnly?: boolean;
  /**
   * When supplied, reject rows whose fixed-length time range cannot belong to
   * the requested Binance interval.
   */
  interval?: string;
}

const DIRECT_BASE_URL = "https://fapi.binance.com/fapi/v1";
const FUTURES_DATA_BASE_URL = "https://fapi.binance.com/futures/data";
export const DEFAULT_FUTURES_REQUEST_TIMEOUT_MS = 12_000;
export const BINANCE_PROXY_FAILURE_COOLDOWN_MS = 60_000;
/**
 * REST has no final-candle flag. Leave a small exchange/clock safety window
 * before promoting its final row into official engine history; websocket `x`
 * remains the authoritative immediate finalization signal.
 */
export const BINANCE_REST_CLOSE_SAFETY_MARGIN_MS = 2_000;
const API_SYMBOL_PATTERN = /^[A-Z0-9_]{3,40}$/;
const BINANCE_NUMERIC_STRING = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const BINANCE_KLINE_INTERVAL_PATTERN = /^([1-9]\d*)([mhdwM])$/;
const BINANCE_FIXED_KLINE_UNIT_MS = {
  m: 60_000,
  h: 60 * 60_000,
  d: 24 * 60 * 60_000,
  w: 7 * 24 * 60 * 60_000,
} as const;

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) {
    return undefined;
  }
  if (typeof value === "string" && !BINANCE_NUMERIC_STRING.test(value.trim())) {
    return undefined;
  }
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error !== null
    && typeof error === "object"
    && "name" in error
    && (error as { name?: unknown }).name === "AbortError";
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Binance kline close times are inclusive, so a fixed 1m candle spans
 * `60_000 - 1` milliseconds. Monthly candles are calendar-based, and weekly
 * candles have a Binance-specific week origin, so alignment is checked only
 * where the epoch boundary is unambiguous.
 */
export function matchesBinanceKlineInterval(
  interval: string,
  openTime: number,
  closeTime: number,
): boolean {
  const match = BINANCE_KLINE_INTERVAL_PATTERN.exec(interval);
  if (!match) return false;

  const count = Number(match[1]);
  const unit = match[2];
  if (!Number.isSafeInteger(count) || count < 1) return false;
  if (unit === "M") return true;
  if (unit !== "m" && unit !== "h" && unit !== "d" && unit !== "w") return false;

  const durationMs = count * BINANCE_FIXED_KLINE_UNIT_MS[unit];
  if (!Number.isSafeInteger(durationMs)) return false;
  if (closeTime - openTime !== durationMs - 1) return false;

  const hasUnambiguousEpochAlignment = unit === "m"
    || unit === "h"
    || (unit === "d" && count === 1);
  return !hasUnambiguousEpochAlignment || openTime % durationMs === 0;
}

function parseFuturesKlineRow(
  entry: unknown,
  now: number,
  interval?: string,
): BinanceFuturesKline | undefined {
  if (!Array.isArray(entry) || entry.length < 7) return undefined;
  const openTime = asFiniteNumber(entry[0]);
  const open = asFiniteNumber(entry[1]);
  const high = asFiniteNumber(entry[2]);
  const low = asFiniteNumber(entry[3]);
  const close = asFiniteNumber(entry[4]);
  const volume = asFiniteNumber(entry[5]);
  const closeTime = asFiniteNumber(entry[6]);
  if (
    openTime === undefined || closeTime === undefined ||
    open === undefined || high === undefined || low === undefined ||
    close === undefined || volume === undefined ||
    !Number.isSafeInteger(openTime) || !Number.isSafeInteger(closeTime) ||
    openTime < 0 || closeTime <= openTime ||
    open <= 0 || high <= 0 || low <= 0 || close <= 0 || volume < 0 ||
    high < Math.max(open, close, low) || low > Math.min(open, close, high) ||
    (interval !== undefined && !matchesBinanceKlineInterval(interval, openTime, closeTime))
  ) return undefined;
  return {
    openTime,
    closeTime,
    open,
    high,
    low,
    close,
    volume,
    isClosed: closeTime <= now - BINANCE_REST_CLOSE_SAFETY_MARGIN_MS,
  };
}

export function parseFuturesKlinePayload(
  payload: unknown,
  options: FuturesKlineParseOptions = {},
): FuturesKlineParseResult {
  if (!Array.isArray(payload)) throw new Error("Dữ liệu nến Binance Futures không hợp lệ.");
  const now = options.now ?? Date.now();
  if (!Number.isFinite(now)) throw new Error("Mốc thời gian kiểm tra nến Binance Futures không hợp lệ.");
  const closedOnly = options.closedOnly ?? true;
  const rows = new Map<number, BinanceFuturesKline>();
  const diagnostics: FuturesKlineParseDiagnostics = {
    inputRows: payload.length,
    acceptedRows: 0,
    malformedRows: 0,
    openRows: 0,
    duplicateRows: 0,
  };

  for (const entry of payload) {
    const candle = parseFuturesKlineRow(entry, now, options.interval);
    if (!candle) {
      diagnostics.malformedRows += 1;
      continue;
    }
    if (closedOnly && !candle.isClosed) {
      diagnostics.openRows += 1;
      continue;
    }
    if (rows.has(candle.openTime)) diagnostics.duplicateRows += 1;
    rows.set(candle.openTime, candle);
  }

  const klines = [...rows.values()].sort((left, right) => left.openTime - right.openTime);
  diagnostics.acceptedRows = klines.length;
  return { klines, diagnostics };
}

function priceTickSize(filters: unknown, pricePrecision: number): number {
  const priceFilter = Array.isArray(filters)
    ? filters.find((filter) => filter && typeof filter === "object" && (filter as Record<string, unknown>).filterType === "PRICE_FILTER") as Record<string, unknown> | undefined
    : undefined;
  const tickSize = asFiniteNumber(priceFilter?.tickSize);
  return tickSize && tickSize > 0 ? tickSize : 10 ** -pricePrecision;
}

function exchangePrecision(value: unknown, fallback = 8): number {
  const parsed = asFiniteNumber(value);
  return parsed !== undefined
    && Number.isInteger(parsed)
    && parsed >= 0
    && parsed <= 18
    ? parsed
    : fallback;
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

function requestTimeoutMs(value: number | undefined): number {
  if (value === undefined) return DEFAULT_FUTURES_REQUEST_TIMEOUT_MS;
  if (!Number.isFinite(value) || value < 1) {
    throw new Error("Thời gian chờ Binance Futures không hợp lệ.");
  }
  return Math.min(60_000, Math.trunc(value));
}

function requestSignal(parentSignal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromParent = () => controller.abort();
  if (parentSignal?.aborted) controller.abort();
  else parentSignal?.addEventListener("abort", abortFromParent, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeOut: () => timedOut,
    dispose: () => {
      clearTimeout(timeout);
      parentSignal?.removeEventListener("abort", abortFromParent);
    },
  };
}

class BinanceHttpResponseError extends Error {
  constructor(readonly status: number) {
    super(`Binance Futures trả về HTTP ${status}.`);
    this.name = "BinanceHttpResponseError";
  }
}

class BinanceNetworkRequestError extends Error {
  constructor(readonly source: unknown) {
    super("Không thể kết nối đến Binance Futures.");
    this.name = "BinanceNetworkRequestError";
  }
}

class BinanceResponseParseError extends Error {
  constructor(readonly source: unknown) {
    super("Phản hồi Binance Futures không phải JSON hợp lệ.");
    this.name = "BinanceResponseParseError";
  }
}

class BinanceRequestTimeoutError extends Error {
  constructor() {
    super("Yêu cầu Binance Futures quá thời gian chờ.");
    this.name = "BinanceRequestTimeoutError";
  }
}

function publicRequestError(error: unknown): unknown {
  return error instanceof BinanceNetworkRequestError || error instanceof BinanceResponseParseError
    ? error.source
    : error;
}

function canFallbackFromProxy(error: unknown, signal?: AbortSignal): boolean {
  if (isAbortError(error, signal)) return false;
  return error instanceof BinanceNetworkRequestError
    || error instanceof BinanceRequestTimeoutError
    || (error instanceof BinanceHttpResponseError && (error.status === 403 || error.status === 451));
}

function assertApiSymbol(symbol: string): string {
  const normalized = symbol.trim().toUpperCase();
  if (!API_SYMBOL_PATTERN.test(normalized)) {
    throw new Error("Mã hợp đồng Binance Futures không hợp lệ.");
  }
  return normalized;
}

function boundedKlineLimit(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error("Giới hạn số nến Binance Futures không hợp lệ.");
  }
  return Math.min(1_500, Math.max(1, Math.trunc(value)));
}

function assertUsableKlinePage(
  payload: readonly unknown[],
  parsed: FuturesKlineParseResult,
): void {
  if (payload.length > 0 && parsed.diagnostics.malformedRows > 0) {
    throw new Error("Dữ liệu nến Binance Futures chứa hàng không hợp lệ.");
  }
}

/**
 * Cloudflare's edge IPs are blocked by the CDN in front of Binance, so the
 * same-origin proxy answers 403 there while a direct browser request succeeds
 * (Binance sends `Access-Control-Allow-Origin: *`). A failure puts the proxy
 * on a short cooldown, rather than permanently poisoning the page after one
 * transient timeout or network error.
 */
let proxyUnavailableUntil = 0;

export function resetBinanceProxyAvailability(): void {
  proxyUnavailableUntil = 0;
}

async function requestJson<T>(
  path: string,
  options: FuturesRequestOptions = {},
): Promise<T> {
  const fetcher = options.fetcher ?? fetch;
  const preferredBaseUrl = options.baseUrl
    ?? (Date.now() < proxyUnavailableUntil ? DIRECT_BASE_URL : resolveRuntimeProxyPath("/binance-futures-api"));
  const configuredBaseUrl = normalizeBaseUrl(preferredBaseUrl);

  const request = async (baseUrl: string) => {
    const deadline = requestSignal(options.signal, requestTimeoutMs(options.timeoutMs));
    try {
      let response: Response;
      try {
        response = await fetcher(`${baseUrl}${path}`, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: deadline.signal,
        });
      } catch (error) {
        if (deadline.didTimeOut() && !options.signal?.aborted) {
          throw new BinanceRequestTimeoutError();
        }
        if (isAbortError(error, options.signal)) throw error;
        throw new BinanceNetworkRequestError(error);
      }

      try {
        if (!response.ok) {
          throw new BinanceHttpResponseError(response.status);
        }
        return (await response.json()) as T;
      } catch (error) {
        if (deadline.didTimeOut() && !options.signal?.aborted) {
          throw new BinanceRequestTimeoutError();
        }
        if (error instanceof BinanceHttpResponseError) throw error;
        if (isAbortError(error, options.signal)) throw error;
        throw new BinanceResponseParseError(error);
      }
    } finally {
      deadline.dispose();
    }
  };

  try {
    return await request(configuredBaseUrl);
  } catch (error) {
    const canUseDirectFallback =
      !options.baseUrl &&
      configuredBaseUrl !== DIRECT_BASE_URL &&
      canFallbackFromProxy(error, options.signal);

    if (!canUseDirectFallback) throw publicRequestError(error);
    proxyUnavailableUntil = Date.now() + BINANCE_PROXY_FAILURE_COOLDOWN_MS;
    try {
      return await request(DIRECT_BASE_URL);
    } catch (fallbackError) {
      throw publicRequestError(fallbackError);
    }
  }
}

/**
 * Parses only contracts that Binance currently marks as tradable perpetuals.
 * No quote-asset allowlist is applied, so USDT, USDC and future USDⓈ-M quote
 * assets are all retained.
 */
export function parseFuturesExchangeInfo(
  payload: ExchangeInfoResponse,
): BinanceFuturesContract[] {
  if (!Array.isArray(payload?.symbols)) {
    throw new Error("Dữ liệu exchangeInfo của Binance không hợp lệ.");
  }

  const contracts = new Map<string, BinanceFuturesContract>();

  for (const rawEntry of payload.symbols as ExchangeInfoSymbol[]) {
    const contractType = rawEntry?.contractType;
    if (
      (contractType !== "PERPETUAL" &&
        contractType !== "TRADIFI_PERPETUAL") ||
      rawEntry?.status !== "TRADING"
    ) {
      continue;
    }

    const apiSymbol = asNonEmptyString(rawEntry.symbol)?.toUpperCase();
    const baseAsset = asNonEmptyString(rawEntry.baseAsset)?.toUpperCase();
    const quoteAsset = asNonEmptyString(rawEntry.quoteAsset)?.toUpperCase();

    if (
      !apiSymbol ||
      !baseAsset ||
      !quoteAsset ||
      !API_SYMBOL_PATTERN.test(apiSymbol)
    ) {
      continue;
    }

    const pricePrecision = exchangePrecision(rawEntry.pricePrecision);
    const quantityPrecision = exchangePrecision(rawEntry.quantityPrecision);
    const onboardDate = asFiniteNumber(rawEntry.onboardDate);

    contracts.set(apiSymbol, {
      apiSymbol,
      displaySymbol: `${baseAsset}/${quoteAsset}`,
      pair: asNonEmptyString(rawEntry.pair)?.toUpperCase() ?? apiSymbol,
      baseAsset,
      quoteAsset,
      marginAsset:
        asNonEmptyString(rawEntry.marginAsset)?.toUpperCase() ?? quoteAsset,
      contractType,
      status: "TRADING",
      onboardDate: onboardDate !== undefined
        && Number.isSafeInteger(onboardDate)
        && onboardDate >= 0
        ? onboardDate
        : 0,
      pricePrecision,
      quantityPrecision,
      tickSize: priceTickSize(rawEntry.filters, pricePrecision),
    });
  }

  return [...contracts.values()].sort((left, right) => {
    const quoteRank = (quoteAsset: string) =>
      quoteAsset === "USDT" ? 0 : quoteAsset === "USDC" ? 1 : 2;
    return (
      quoteRank(left.quoteAsset) - quoteRank(right.quoteAsset) ||
      left.baseAsset.localeCompare(right.baseAsset) ||
      left.quoteAsset.localeCompare(right.quoteAsset)
    );
  });
}

export async function fetchFuturesContracts(
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesContract[]> {
  const payload = await requestJson<ExchangeInfoResponse>(
    "/exchangeInfo",
    options,
  );
  const contracts = parseFuturesExchangeInfo(payload);

  if (contracts.length === 0) {
    throw new Error("Binance không trả về hợp đồng perpetual đang giao dịch.");
  }

  return contracts;
}

function parseFuturesTickerRecord(
  payload: unknown,
  expectedSymbol?: string,
): BinanceFuturesTicker | undefined {
  const record = asRecord(payload);
  const apiSymbol = asNonEmptyString(record?.symbol)?.toUpperCase();
  const lastPrice = asFiniteNumber(record?.lastPrice);
  const priceChangePercent = asFiniteNumber(record?.priceChangePercent);
  const highPrice = asFiniteNumber(record?.highPrice);
  const lowPrice = asFiniteNumber(record?.lowPrice);
  const quoteVolume = asFiniteNumber(record?.quoteVolume);

  if (
    !apiSymbol ||
    (expectedSymbol !== undefined && apiSymbol !== expectedSymbol) ||
    lastPrice === undefined ||
    lastPrice <= 0 ||
    priceChangePercent === undefined ||
    highPrice === undefined ||
    lowPrice === undefined ||
    quoteVolume === undefined ||
    highPrice <= 0 ||
    lowPrice <= 0 ||
    highPrice < Math.max(lastPrice, lowPrice) ||
    lowPrice > Math.min(lastPrice, highPrice) ||
    quoteVolume < 0
  ) {
    return undefined;
  }

  return {
    apiSymbol,
    lastPrice,
    priceChangePercent,
    highPrice,
    lowPrice,
    quoteVolume,
  };
}

export async function fetchFuturesTicker(
  apiSymbol: string,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesTicker> {
  const symbol = assertApiSymbol(apiSymbol);
  const payload = await requestJson<unknown>(
    `/ticker/24hr?symbol=${encodeURIComponent(symbol)}`,
    options,
  );
  const ticker = parseFuturesTickerRecord(payload, symbol);
  if (!ticker) throw new Error(`Ticker ${symbol} của Binance không hợp lệ.`);

  return ticker;
}

/**
 * Fetches Binance's all-symbol 24 hour ticker snapshot. Invalid rows are
 * discarded so a malformed low-volume contract cannot prevent scanner ranking.
 */
export async function fetchFuturesTickers(
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesTicker[]> {
  const payload = await requestJson<unknown>("/ticker/24hr", options);
  if (!Array.isArray(payload)) throw new Error("Danh sách ticker Futures của Binance không hợp lệ.");

  const tickers = new Map<string, BinanceFuturesTicker>();
  for (const row of payload) {
    const ticker = parseFuturesTickerRecord(row);
    if (ticker) tickers.set(ticker.apiSymbol, ticker);
  }
  if (tickers.size === 0) throw new Error("Binance không trả về ticker Futures hợp lệ.");
  return [...tickers.values()];
}

export async function fetchFuturesPremiumIndex(
  apiSymbol: string,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesPremiumIndex> {
  const symbol = assertApiSymbol(apiSymbol);
  const payload = await requestJson<unknown>(
    `/premiumIndex?symbol=${encodeURIComponent(symbol)}`,
    { ...options, baseUrl: options.baseUrl ?? DIRECT_BASE_URL },
  );
  const record = asRecord(payload);
  const payloadSymbol = asNonEmptyString(record?.symbol)?.toUpperCase();
  const markPrice = asFiniteNumber(record?.markPrice);
  const indexPrice = asFiniteNumber(record?.indexPrice);
  const lastFundingRate = asFiniteNumber(record?.lastFundingRate);
  const nextFundingTime = asFiniteNumber(record?.nextFundingTime);
  const timestamp = asFiniteNumber(record?.time);

  if (
    payloadSymbol !== symbol ||
    markPrice === undefined ||
    indexPrice === undefined ||
    lastFundingRate === undefined ||
    nextFundingTime === undefined ||
    timestamp === undefined ||
    markPrice <= 0 ||
    indexPrice <= 0 ||
    !Number.isSafeInteger(nextFundingTime) ||
    nextFundingTime < 0 ||
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0
  ) {
    throw new Error(`Premium index ${symbol} của Binance không hợp lệ.`);
  }

  return {
    apiSymbol: symbol,
    markPrice,
    indexPrice,
    lastFundingRate,
    nextFundingTime,
    timestamp,
  };
}

export async function fetchFuturesOpenInterest(
  apiSymbol: string,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesOpenInterest> {
  const symbol = assertApiSymbol(apiSymbol);
  const payload = await requestJson<unknown>(
    `/openInterest?symbol=${encodeURIComponent(symbol)}`,
    { ...options, baseUrl: options.baseUrl ?? DIRECT_BASE_URL },
  );
  const record = asRecord(payload);
  const payloadSymbol = asNonEmptyString(record?.symbol)?.toUpperCase();
  const openInterest = asFiniteNumber(record?.openInterest);
  const timestamp = asFiniteNumber(record?.time);

  if (
    payloadSymbol !== symbol ||
    openInterest === undefined ||
    timestamp === undefined ||
    openInterest < 0 ||
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0
  ) {
    throw new Error(`Open interest ${symbol} của Binance không hợp lệ.`);
  }

  return { apiSymbol: symbol, openInterest, timestamp };
}

export async function fetchFuturesLongShortRatio(
  apiSymbol: string,
  period = "5m",
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesLongShortRatio> {
  const symbol = assertApiSymbol(apiSymbol);
  const safePeriod = period.trim();
  if (!/^\d+[mhd]$/.test(safePeriod)) {
    throw new Error("Chu kỳ Long/Short Futures không hợp lệ.");
  }

  const payload = await requestJson<unknown[]>(
    `/globalLongShortAccountRatio?symbol=${encodeURIComponent(symbol)}&period=${encodeURIComponent(safePeriod)}&limit=1`,
    { ...options, baseUrl: options.baseUrl ?? FUTURES_DATA_BASE_URL },
  );
  const latest = Array.isArray(payload) ? payload.at(-1) : undefined;
  const entry = latest && typeof latest === "object"
    ? latest as Record<string, unknown>
    : undefined;
  const payloadSymbol = asNonEmptyString(entry?.symbol)?.toUpperCase();
  const longAccount = asFiniteNumber(entry?.longAccount);
  const shortAccount = asFiniteNumber(entry?.shortAccount);
  const longShortRatio = asFiniteNumber(entry?.longShortRatio);
  const timestamp = asFiniteNumber(entry?.timestamp);

  if (
    payloadSymbol !== symbol ||
    longAccount === undefined ||
    shortAccount === undefined ||
    longShortRatio === undefined ||
    timestamp === undefined ||
    longAccount < 0 ||
    shortAccount < 0 ||
    longAccount > 1 ||
    shortAccount > 1 ||
    longShortRatio < 0 ||
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0
  ) {
    throw new Error(`Tỷ lệ Long/Short ${symbol} của Binance không hợp lệ.`);
  }

  return {
    apiSymbol: symbol,
    longAccount,
    shortAccount,
    longShortRatio,
    timestamp,
  };
}

function assertFuturesDataPeriod(period: string): string {
  const safePeriod = period.trim();
  if (!FUTURES_DATA_PERIODS.has(safePeriod)) {
    throw new Error("Chu kỳ dữ liệu Binance Futures không hợp lệ.");
  }
  return safePeriod;
}

function assertDerivativesHistoryLimit(limit: number): number {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_DERIVATIVES_HISTORY_LIMIT) {
    throw new Error("Giới hạn lịch sử Binance Futures không hợp lệ.");
  }
  return limit;
}

function assertStrictTimestampOrder<T extends { timestamp: number }>(rows: readonly T[], label: string): void {
  for (let index = 1; index < rows.length; index += 1) {
    if (rows[index].timestamp <= rows[index - 1].timestamp) {
      throw new Error(`${label} của Binance không theo thứ tự thời gian tăng dần.`);
    }
  }
}

export async function fetchFuturesOpenInterestHistory(
  apiSymbol: string,
  period = "5m",
  limit = 30,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesOpenInterestStat[]> {
  const symbol = assertApiSymbol(apiSymbol);
  const safePeriod = assertFuturesDataPeriod(period);
  const safeLimit = assertDerivativesHistoryLimit(limit);
  const payload = await requestJson<unknown[]>(
    `/openInterestHist?symbol=${encodeURIComponent(symbol)}&period=${encodeURIComponent(safePeriod)}&limit=${safeLimit}`,
    { ...options, baseUrl: options.baseUrl ?? FUTURES_DATA_BASE_URL },
  );
  if (!Array.isArray(payload)) throw new Error(`Lịch sử open interest ${symbol} của Binance không hợp lệ.`);

  const rows = payload.map((raw): BinanceFuturesOpenInterestStat => {
    const entry = asRecord(raw);
    const payloadSymbol = asNonEmptyString(entry?.symbol)?.toUpperCase();
    const sumOpenInterest = asFiniteNumber(entry?.sumOpenInterest);
    const sumOpenInterestValue = asFiniteNumber(entry?.sumOpenInterestValue);
    const timestamp = asFiniteNumber(entry?.timestamp);
    if (
      payloadSymbol !== symbol ||
      sumOpenInterest === undefined || sumOpenInterest < 0 ||
      sumOpenInterestValue === undefined || sumOpenInterestValue < 0 ||
      timestamp === undefined || !Number.isSafeInteger(timestamp) || timestamp < 0
    ) throw new Error(`Lịch sử open interest ${symbol} của Binance không hợp lệ.`);
    return { apiSymbol: symbol, sumOpenInterest, sumOpenInterestValue, timestamp };
  });
  assertStrictTimestampOrder(rows, `Lịch sử open interest ${symbol}`);
  return rows;
}

async function fetchFuturesLongShortHistoryEndpoint(
  apiSymbol: string,
  endpoint: "globalLongShortAccountRatio" | "topLongShortAccountRatio" | "topLongShortPositionRatio",
  period = "5m",
  limit = 30,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesLongShortRatio[]> {
  const symbol = assertApiSymbol(apiSymbol);
  const safePeriod = assertFuturesDataPeriod(period);
  const safeLimit = assertDerivativesHistoryLimit(limit);
  const payload = await requestJson<unknown[]>(
    `/${endpoint}?symbol=${encodeURIComponent(symbol)}&period=${encodeURIComponent(safePeriod)}&limit=${safeLimit}`,
    { ...options, baseUrl: options.baseUrl ?? FUTURES_DATA_BASE_URL },
  );
  if (!Array.isArray(payload)) throw new Error(`Lịch sử Long/Short ${symbol} của Binance không hợp lệ.`);

  const rows = payload.map((raw): BinanceFuturesLongShortRatio => {
    const entry = asRecord(raw);
    const payloadSymbol = asNonEmptyString(entry?.symbol)?.toUpperCase();
    const longAccount = asFiniteNumber(entry?.longAccount);
    const shortAccount = asFiniteNumber(entry?.shortAccount);
    const longShortRatio = asFiniteNumber(entry?.longShortRatio);
    const timestamp = asFiniteNumber(entry?.timestamp);
    if (
      payloadSymbol !== symbol ||
      longAccount === undefined || longAccount < 0 || longAccount > 1 ||
      shortAccount === undefined || shortAccount < 0 || shortAccount > 1 ||
      longShortRatio === undefined || longShortRatio < 0 ||
      timestamp === undefined || !Number.isSafeInteger(timestamp) || timestamp < 0
    ) throw new Error(`Lịch sử Long/Short ${symbol} của Binance không hợp lệ.`);
    return { apiSymbol: symbol, longAccount, shortAccount, longShortRatio, timestamp };
  });
  assertStrictTimestampOrder(rows, `Lịch sử Long/Short ${symbol}`);
  return rows;
}

export function fetchFuturesLongShortRatioHistory(
  apiSymbol: string,
  period = "5m",
  limit = 30,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesLongShortRatio[]> {
  return fetchFuturesLongShortHistoryEndpoint(apiSymbol, "globalLongShortAccountRatio", period, limit, options);
}

export function fetchFuturesTopTraderAccountRatioHistory(
  apiSymbol: string,
  period = "5m",
  limit = 30,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesLongShortRatio[]> {
  return fetchFuturesLongShortHistoryEndpoint(apiSymbol, "topLongShortAccountRatio", period, limit, options);
}

export function fetchFuturesTopTraderPositionRatioHistory(
  apiSymbol: string,
  period = "5m",
  limit = 30,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesLongShortRatio[]> {
  return fetchFuturesLongShortHistoryEndpoint(apiSymbol, "topLongShortPositionRatio", period, limit, options);
}

export async function fetchFuturesTakerBuySellHistory(
  apiSymbol: string,
  period = "5m",
  limit = 30,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesTakerBuySell[]> {
  const symbol = assertApiSymbol(apiSymbol);
  const safePeriod = assertFuturesDataPeriod(period);
  const safeLimit = assertDerivativesHistoryLimit(limit);
  const payload = await requestJson<unknown[]>(
    `/takerlongshortRatio?symbol=${encodeURIComponent(symbol)}&period=${encodeURIComponent(safePeriod)}&limit=${safeLimit}`,
    { ...options, baseUrl: options.baseUrl ?? FUTURES_DATA_BASE_URL },
  );
  if (!Array.isArray(payload)) throw new Error(`Lịch sử taker buy/sell ${symbol} của Binance không hợp lệ.`);

  const rows = payload.map((raw): BinanceFuturesTakerBuySell => {
    const entry = asRecord(raw);
    const buySellRatio = asFiniteNumber(entry?.buySellRatio);
    const buyVolume = asFiniteNumber(entry?.buyVol);
    const sellVolume = asFiniteNumber(entry?.sellVol);
    const timestamp = asFiniteNumber(entry?.timestamp);
    if (
      buySellRatio === undefined || buySellRatio < 0 ||
      buyVolume === undefined || buyVolume < 0 ||
      sellVolume === undefined || sellVolume < 0 ||
      timestamp === undefined || !Number.isSafeInteger(timestamp) || timestamp < 0
    ) throw new Error(`Lịch sử taker buy/sell ${symbol} của Binance không hợp lệ.`);
    return { apiSymbol: symbol, buySellRatio, buyVolume, sellVolume, timestamp };
  });
  assertStrictTimestampOrder(rows, `Lịch sử taker buy/sell ${symbol}`);
  return rows;
}

export async function fetchFuturesFundingRateHistory(
  apiSymbol: string,
  limit = 30,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesFundingRate[]> {
  const symbol = assertApiSymbol(apiSymbol);
  const safeLimit = assertDerivativesHistoryLimit(limit);
  const payload = await requestJson<unknown[]>(
    `/fundingRate?symbol=${encodeURIComponent(symbol)}&limit=${safeLimit}`,
    { ...options, baseUrl: options.baseUrl ?? DIRECT_BASE_URL },
  );
  if (!Array.isArray(payload)) throw new Error(`Lịch sử funding ${symbol} của Binance không hợp lệ.`);

  const rows = payload.map((raw): BinanceFuturesFundingRate => {
    const entry = asRecord(raw);
    const payloadSymbol = asNonEmptyString(entry?.symbol)?.toUpperCase();
    const fundingRate = asFiniteNumber(entry?.fundingRate);
    const fundingTime = asFiniteNumber(entry?.fundingTime);
    const markPrice = entry?.markPrice === undefined ? undefined : asFiniteNumber(entry.markPrice);
    if (
      payloadSymbol !== symbol ||
      fundingRate === undefined ||
      fundingTime === undefined || !Number.isSafeInteger(fundingTime) || fundingTime < 0 ||
      (entry?.markPrice !== undefined && (markPrice === undefined || markPrice <= 0))
    ) throw new Error(`Lịch sử funding ${symbol} của Binance không hợp lệ.`);
    return { apiSymbol: symbol, fundingRate, fundingTime, ...(markPrice !== undefined ? { markPrice } : {}) };
  });
  assertStrictTimestampOrder(rows.map((row) => ({ ...row, timestamp: row.fundingTime })), `Lịch sử funding ${symbol}`);
  return rows;
}

export async function fetchFuturesRunningKline(
  apiSymbol: string,
  interval: string,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesKline | undefined> {
  const symbol = assertApiSymbol(apiSymbol);
  const safeInterval = interval.trim();
  if (!/^(?:[1-9]\d*)(?:m|h|d|w|M)$/.test(safeInterval)) {
    throw new Error("Khung thời gian Binance Futures không hợp lệ.");
  }

  const payload = await requestJson<unknown[]>(
    `/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(safeInterval)}&limit=1`,
    options,
  );
  const parsed = parseFuturesKlinePayload(payload, {
    closedOnly: false,
    interval: safeInterval,
  });
  assertUsableKlinePage(payload, parsed);
  return parsed.klines.at(-1);
}

export async function fetchFuturesKlines(
  apiSymbol: string,
  interval: string,
  limit = 100,
  options: FuturesRequestOptions = {},
): Promise<BinanceFuturesKline[]> {
  const symbol = assertApiSymbol(apiSymbol);
  const safeInterval = interval.trim();
  if (!/^(?:[1-9]\d*)(?:m|h|d|w|M)$/.test(safeInterval)) {
    throw new Error("Khung thời gian Binance Futures không hợp lệ.");
  }

  const safeLimit = boundedKlineLimit(limit);
  const payload = await requestJson<unknown[]>(
    `/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(safeInterval)}&limit=${safeLimit}`,
    options,
  );

  try {
    const parsed = parseFuturesKlinePayload(payload, {
      closedOnly: true,
      interval: safeInterval,
    });
    assertUsableKlinePage(payload, parsed);
    return parsed.klines;
  } catch {
    throw new Error(`Dữ liệu nến ${symbol} của Binance không hợp lệ.`);
  }
}

export interface HistoricalKlineRequest {
  apiSymbol: string;
  interval: string;
  startTime: number;
  endTime: number;
  limit?: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
  onPage?: (count: number) => void;
}

export async function fetchHistoricalFuturesKlines(request: HistoricalKlineRequest): Promise<readonly BinanceFuturesKline[]> {
  const symbol = assertApiSymbol(request.apiSymbol);
  const interval = request.interval.trim();
  if (
    !/^(?:[1-9]\d*)(?:m|h|d|w|M)$/.test(interval) ||
    !Number.isSafeInteger(request.startTime) ||
    !Number.isSafeInteger(request.endTime) ||
    request.startTime < 0 ||
    request.startTime >= request.endTime
  ) throw new Error("Tham số lịch sử Binance Futures không hợp lệ.");

  const limit = boundedKlineLimit(request.limit ?? 1_500);
  const rows = new Map<number, BinanceFuturesKline>();
  const endTime = Math.trunc(request.endTime);
  const now = Date.now();
  let cursor = Math.trunc(request.startTime);

  while (cursor < endTime) {
    const payload = await requestJson<unknown[]>(
      `/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=${limit}&startTime=${cursor}&endTime=${endTime}`,
      {
        signal: request.signal,
        fetcher: request.fetcher,
        baseUrl: request.baseUrl,
        timeoutMs: request.timeoutMs,
      },
    );
    if (!Array.isArray(payload)) {
      throw new Error(`Dữ liệu nến lịch sử ${symbol} của Binance không hợp lệ.`);
    }
    if (payload.length === 0) break;

    const page = parseFuturesKlinePayload(payload, {
      now,
      closedOnly: true,
      interval,
    });
    assertUsableKlinePage(payload, page);
    const parsed = page.klines;
    const pageRows = parsed.filter((candle) => candle.openTime >= request.startTime && candle.closeTime <= endTime);
    for (const candle of pageRows) rows.set(candle.openTime, candle);
    request.onPage?.(rows.size);

    const latestOpen = parsed.at(-1)?.openTime;
    if (latestOpen === undefined || latestOpen < cursor || payload.length < limit) break;
    cursor = latestOpen + 1;
  }

  return [...rows.values()].sort((left, right) => left.openTime - right.openTime);
}
