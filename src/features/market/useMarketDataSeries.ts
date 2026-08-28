import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  createMarketSeriesKey,
  marketDataStore,
  type MarketSeriesSnapshot,
} from "./market-data-store";
import { shouldRefreshPeriodicHistory } from "./market-scheduling";

interface UseMarketDataSeriesOptions {
  limit: number;
  refreshIntervalMs?: number;
  enabled?: boolean;
  /** Re-render subscribers for forming-candle updates when true. */
  includeRunning?: boolean;
  refreshKey?: string | number;
  forceRefresh?: boolean;
}

export interface MarketDataSeriesRequest {
  apiSymbol: string;
  interval: string;
  limit: number;
}

type MarketDataGroupRevisionMode = "store" | "closed-data";

interface UseMarketDataSeriesGroupOptions {
  refreshIntervalMs?: number;
  enabled?: boolean;
  /** Re-render subscribers for forming-candle updates when true. */
  includeRunning?: boolean;
  /**
   * `closed-data` ignores refresh/status metadata churn once candles exist and
   * re-renders only when the exact closed OHLCV/finality input changes.
   */
  revisionMode?: MarketDataGroupRevisionMode;
}

function currentVisibility() {
  return typeof document !== "undefined" && document.visibilityState === "hidden"
    ? "hidden" as const
    : "visible" as const;
}

function closedDataRevision(snapshot: MarketSeriesSnapshot): string {
  if (snapshot.closed.length === 0) return `empty:${snapshot.status}`;
  return snapshot.closed.map((candle) => [
    candle.openTime,
    candle.closeTime,
    candle.open,
    candle.high,
    candle.low,
    candle.close,
    candle.volume,
    candle.isClosed === true ? 1 : candle.isClosed === false ? 0 : "",
  ].join(",")).join(";");
}

export function useMarketDataSeries(
  apiSymbol: string,
  interval: string,
  options: UseMarketDataSeriesOptions,
): MarketSeriesSnapshot {
  const {
    limit,
    refreshIntervalMs,
    enabled = true,
    includeRunning = true,
    refreshKey,
    forceRefresh = false,
  } = options;
  const key = useMemo(
    () => createMarketSeriesKey(apiSymbol, interval),
    [apiSymbol, interval],
  );
  const subscribe = useCallback(
    (listener: () => void) => marketDataStore.subscribe(key, listener, { includeRunning }),
    [includeRunning, key],
  );
  const getRevision = useCallback(
    () => {
      const snapshot = marketDataStore.getSnapshot(key);
      return includeRunning ? snapshot.revision : snapshot.historyRevision;
    },
    [includeRunning, key],
  );
  const revision = useSyncExternalStore(subscribe, getRevision, getRevision);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const refresh = () => {
      void marketDataStore.ensureHistory(key, {
        limit,
        signal: controller.signal,
        forceRefresh,
      }).catch(() => undefined);
    };
    const refreshIfVisible = () => {
      if (shouldRefreshPeriodicHistory(currentVisibility())) refresh();
    };
    const onVisibilityChange = () => {
      if (shouldRefreshPeriodicHistory(currentVisibility())) refresh();
    };

    // Preserve the existing eager initial load. Only recurring refreshes are
    // suppressed while the tab is hidden, then refreshed immediately on return.
    refresh();
    const timer = refreshIntervalMs && refreshIntervalMs > 0
      ? window.setInterval(refreshIfVisible, refreshIntervalMs)
      : undefined;
    if (timer !== undefined && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearInterval(timer);
      if (timer !== undefined && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [enabled, forceRefresh, key, limit, refreshIntervalMs, refreshKey]);

  return useMemo(
    () => ({
      revision,
      snapshot: marketDataStore.getSnapshot(key),
    }),
    [key, revision],
  ).snapshot;
}

/**
 * Dynamic timeframe consumers such as reaction levels cannot call one hook
 * per item. This group variant shares a subscription and refresh timer across
 * its unique keyed series while preserving the same store contract.
 */
export function useMarketDataSeriesGroup(
  requests: readonly MarketDataSeriesRequest[],
  options: UseMarketDataSeriesGroupOptions = {},
): readonly MarketSeriesSnapshot[] {
  const {
    refreshIntervalMs,
    enabled = true,
    includeRunning = true,
    revisionMode = "store",
  } = options;
  const keys = useMemo(() => requests.map((request) => createMarketSeriesKey(request.apiSymbol, request.interval)), [requests]);
  const uniqueKeys = useMemo(
    () => [...new Map(keys.map((key) => [key.id, key])).values()],
    [keys],
  );
  const keyIdentity = uniqueKeys.map((key) => key.id).join("|");
  const subscribe = useCallback(
    (listener: () => void) => {
      const unsubscribers = uniqueKeys.map((key) => marketDataStore.subscribe(key, listener, { includeRunning }));
      return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
    },
    [includeRunning, uniqueKeys],
  );
  const getRevision = useCallback(
    () => uniqueKeys
      .map((key) => {
        const snapshot = marketDataStore.getSnapshot(key);
        if (revisionMode === "closed-data") return closedDataRevision(snapshot);
        return includeRunning ? snapshot.revision : snapshot.historyRevision;
      })
      .join("|"),
    [includeRunning, revisionMode, uniqueKeys],
  );
  const revision = useSyncExternalStore(subscribe, getRevision, getRevision);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const refresh = () => {
      for (const request of requests) {
        void marketDataStore.ensureHistory(createMarketSeriesKey(request.apiSymbol, request.interval), {
          limit: request.limit,
          signal: controller.signal,
        }).catch(() => undefined);
      }
    };
    const refreshIfVisible = () => {
      if (shouldRefreshPeriodicHistory(currentVisibility())) refresh();
    };
    const onVisibilityChange = () => {
      if (shouldRefreshPeriodicHistory(currentVisibility())) refresh();
    };

    refresh();
    const timer = refreshIntervalMs && refreshIntervalMs > 0
      ? window.setInterval(refreshIfVisible, refreshIntervalMs)
      : undefined;
    if (timer !== undefined && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearInterval(timer);
      if (timer !== undefined && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [enabled, keyIdentity, refreshIntervalMs, requests]);

  return useMemo(
    () => ({
      revision,
      snapshots: keys.map((key) => marketDataStore.getSnapshot(key)),
    }),
    [keys, revision],
  ).snapshots;
}
