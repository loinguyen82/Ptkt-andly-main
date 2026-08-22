import type { BinanceFuturesKline } from "@/api/binanceFutures";
import {
  createMarketSeriesKey,
  MARKET_DATA_CACHE_TTL_MS,
  MARKET_DATA_STORE_MAX_ENTRIES,
  marketDataStore,
} from "./market-data-store";

export const SHARED_KLINE_CACHE_TTL_MS = MARKET_DATA_CACHE_TTL_MS;
export const SHARED_KLINE_CACHE_MAX_ENTRIES = MARKET_DATA_STORE_MAX_ENTRIES;

export interface SharedKlineRequestOptions {
  signal?: AbortSignal;
  /** Bypass a completed short-lived page after an explicit refresh/boundary. */
  forceRefresh?: boolean;
}

/**
 * Compatibility adapter while closed-history consumers migrate to the keyed
 * market-data store. Consumer abort remains isolated from the shared request.
 */
export function requestSharedFuturesKlines(
  apiSymbol: string,
  interval: string,
  limit: number,
  options: SharedKlineRequestOptions = {},
): Promise<BinanceFuturesKline[]> {
  return marketDataStore.ensureHistory(createMarketSeriesKey(apiSymbol, interval), {
    limit,
    signal: options.signal,
    forceRefresh: options.forceRefresh,
  }).then((klines) => [...klines]);
}

/** Test and logout boundary helper. */
export function resetSharedFuturesKlineRequests(): void {
  marketDataStore.reset();
}
