import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchHistoricalFuturesKlines,
  fetchFuturesLongShortRatio,
  fetchFuturesOpenInterest,
  fetchFuturesPremiumIndex,
  fetchFuturesRunningKline,
  fetchFuturesTicker,
  type BinanceFuturesContract,
  type BinanceFuturesKline,
  type BinanceFuturesLongShortRatio,
  type BinanceFuturesOpenInterest,
  type BinanceFuturesPremiumIndex,
  type BinanceFuturesTicker,
} from "@/api/binanceFutures";
import { binanceIntervalByTimeframe, tradingPairFromFuturesMarket, type Timeframe, type TradingPair } from "@/data/tradingData";
import {
  binanceFuturesMarketRawStreamUrl,
  parseBinanceKlineStream,
  parseBinanceTickerStream,
} from "./binance-stream";
import {
  createAdaptiveMarketPoller,
  LIVE_MARKET_UPDATE_INTERVAL_MS,
  reconnectDelayMs,
} from "./market-scheduling";
import {
  createMarketSeriesKey,
  marketDataStore,
  mergeClosedMarketKlines,
} from "./market-data-store";
import { useMarketDataSeries } from "./useMarketDataSeries";
import { liveMarketStore } from "./live-market-store";

export { mergeClosedMarketKlines } from "./market-data-store";

const LIVE_TICKER_WATCHDOG_MS = LIVE_MARKET_UPDATE_INTERVAL_MS * 10;
const KLINE_WATCHDOG_MS = LIVE_MARKET_UPDATE_INTERVAL_MS * 10;

const intervalDurationMs: Readonly<Record<Timeframe, number>> = {
  "1M": 60_000,
  "5M": 5 * 60_000,
  "15M": 15 * 60_000,
  "30M": 30 * 60_000,
  "1H": 60 * 60_000,
  "2H": 2 * 60 * 60_000,
  "4H": 4 * 60 * 60_000,
  "6H": 6 * 60 * 60_000,
  "8H": 8 * 60 * 60_000,
  "12H": 12 * 60 * 60_000,
  "1D": 24 * 60 * 60_000,
  "1W": 7 * 24 * 60 * 60_000,
};

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Returns the exact historical interval that was missed before a new forming
 * candle arrived. The end is inclusive in provider timestamp terms, hence the
 * one-millisecond offset from the next candle's open time.
 */
export function missingClosedKlineBackfillRange(
  current: readonly BinanceFuturesKline[],
  observedOpenTime: number,
  intervalMs: number,
): { startTime: number; endTime: number } | undefined {
  if (!Number.isSafeInteger(observedOpenTime) || observedOpenTime < 0 || !Number.isSafeInteger(intervalMs) || intervalMs <= 0) {
    return undefined;
  }
  const latestClosed = current
    .filter((candle) => candle.isClosed === true)
    .sort((left, right) => left.openTime - right.openTime)
    .at(-1);
  if (!latestClosed) return undefined;

  const startTime = latestClosed.openTime + intervalMs;
  const endTime = observedOpenTime - 1;
  return startTime <= endTime ? { startTime, endTime } : undefined;
}

export function useMarketData(selectedContract: BinanceFuturesContract, timeframe: Timeframe) {
  const selectedContractRef = useRef(selectedContract);
  selectedContractRef.current = selectedContract;
  const latestRealtimeTickerRef = useRef<{ ticker: BinanceFuturesTicker; receivedAt: number }>();
  const primaryDataUnavailableRef = useRef(false);
  const tickerUnavailableRef = useRef(false);
  const apiSymbol = selectedContract.apiSymbol;
  const displaySymbol = selectedContract.displaySymbol;
  const requestedIdentity = `${apiSymbol}:${timeframe}`;
  const [marketLoading, setMarketLoading] = useState(true);
  const [marketError, setMarketError] = useState<string>();
  const [unavailablePrimaryData, setUnavailablePrimaryData] = useState<string[]>([]);
  const [marketAttempt, setMarketAttempt] = useState(0);
  const [dailyAttempt, setDailyAttempt] = useState(0);
  const [ticker, setTicker] = useState<BinanceFuturesTicker>();
  const [socketConnected, setSocketConnected] = useState(false);
  const [premiumIndex, setPremiumIndex] = useState<BinanceFuturesPremiumIndex>();
  const [openInterest, setOpenInterest] = useState<BinanceFuturesOpenInterest>();
  const [longShortRatio, setLongShortRatio] = useState<BinanceFuturesLongShortRatio>();
  const [lastUpdated, setLastUpdated] = useState<number>();
  const [marketPair, setMarketPair] = useState<TradingPair | null>(null);
  const [dataIdentity, setDataIdentity] = useState("");
  const primarySeries = useMarketDataSeries(apiSymbol, binanceIntervalByTimeframe[timeframe], {
    limit: 1_000,
    includeRunning: false,
    // The initial history request is coordinated with the ticker below so the
    // chart's loading state covers both required resources as one operation.
    enabled: false,
    refreshKey: marketAttempt,
    forceRefresh: marketAttempt > 0,
  });
  const primarySeriesKey = useMemo(
    () => createMarketSeriesKey(apiSymbol, binanceIntervalByTimeframe[timeframe]),
    [apiSymbol, timeframe],
  );

  useEffect(() => {
    const controller = new AbortController();
    const optionalLabels = ["funding/mark price", "open interest", "tỷ lệ Long/Short"] as const;
    const unavailableOptionalData = new Set<string>();
    const syncUnavailableData = () => {
      if (controller.signal.aborted) return;
      setUnavailablePrimaryData([
        ...(tickerUnavailableRef.current ? ["giá 24h"] : []),
        ...optionalLabels.filter((label) => unavailableOptionalData.has(label)),
      ]);
    };
    const loadOptional = <T,>(label: string, request: Promise<T>, apply: (value: T) => void) => {
      void request
        .then((value) => {
          if (controller.signal.aborted) return;
          unavailableOptionalData.delete(label);
          apply(value);
          syncUnavailableData();
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          unavailableOptionalData.add(label);
          syncUnavailableData();
        });
    };
    setDataIdentity(requestedIdentity);
    primaryDataUnavailableRef.current = false;
    tickerUnavailableRef.current = false;
    setMarketLoading(true); setMarketError(undefined); setUnavailablePrimaryData([]);
    setTicker(undefined); setPremiumIndex(undefined); setOpenInterest(undefined); setLongShortRatio(undefined);
    setMarketPair(null); setLastUpdated(undefined);
    const initialTickerRequest = fetchFuturesTicker(apiSymbol, { signal: controller.signal })
      .then((value) => {
        const receivedAt = Date.now();
        liveMarketStore.publishTicker(value, receivedAt);
        return { value, receivedAt };
      });
    const initialKlinesRequest = marketDataStore.ensureHistory(primarySeriesKey, {
      limit: 1_000,
      signal: controller.signal,
      forceRefresh: marketAttempt > 0,
    });
    // Supplemental metrics should enrich a usable chart, not hold it hostage.
    // Each request reports its own failure while the ticker/candle pair decides
    // whether the initial market view can render.
    loadOptional(
      "funding/mark price",
      fetchFuturesPremiumIndex(apiSymbol, { signal: controller.signal }),
      (value) => setPremiumIndex(value),
    );
    loadOptional(
      "open interest",
      fetchFuturesOpenInterest(apiSymbol, { signal: controller.signal }),
      (value) => setOpenInterest(value),
    );
    loadOptional(
      "tỷ lệ Long/Short",
      fetchFuturesLongShortRatio(apiSymbol, "5m", { signal: controller.signal }),
      (value) => setLongShortRatio(value),
    );
    void Promise.allSettled([initialTickerRequest, initialKlinesRequest]).then((results) => {
      if (controller.signal.aborted) return;
      const initialTicker = results[0].status === "fulfilled" ? results[0].value : undefined;
      const realtimeTicker = latestRealtimeTickerRef.current;
      const nextTicker = realtimeTicker?.ticker.apiSymbol === apiSymbol
        && (!initialTicker || realtimeTicker.receivedAt >= initialTicker.receivedAt)
        ? realtimeTicker.ticker
        : initialTicker?.value;
      const nextKlines = results[1].status === "fulfilled" ? results[1].value : [];
      const storeKlines = marketDataStore.getSnapshot(primarySeriesKey).closed;
      const effectiveKlines = storeKlines.length > 0 ? storeKlines : nextKlines;
      tickerUnavailableRef.current = !nextTicker;
      syncUnavailableData();
      if (!nextTicker && effectiveKlines.length === 0) {
        primaryDataUnavailableRef.current = true;
        throw new Error(`Không có dữ liệu giá cho ${displaySymbol}.`);
      }
      primaryDataUnavailableRef.current = false;
      setTicker(nextTicker);
      setMarketPair(tradingPairFromFuturesMarket(selectedContractRef.current, nextTicker, effectiveKlines));
      setDataIdentity(requestedIdentity);
      setLastUpdated(Date.now());
      setMarketError(effectiveKlines.length === 0 ? "Chưa nhận được dữ liệu nến." : undefined);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setMarketError(errorMessage(error, `Không thể lấy dữ liệu cho ${displaySymbol}.`));
    }).finally(() => { if (!controller.signal.aborted) setMarketLoading(false); });
    return () => controller.abort();
  }, [apiSymbol, displaySymbol, marketAttempt, primarySeriesKey, requestedIdentity, timeframe]);

  // Keep this hook after the primary history effect so an initial 1D primary
  // request can seed the same store page before the daily consumer subscribes.
  const dailySeries = useMarketDataSeries(apiSymbol, "1d", {
    limit: 500,
    // Daily pivots only consume confirmed history. Keep the forming daily
    // candle subscription inside the chart/live series so it cannot rerender
    // the dashboard analysis tree on every stream event.
    includeRunning: false,
    refreshKey: `${dailyAttempt}:${marketAttempt}`,
    forceRefresh: dailyAttempt > 0 || marketAttempt > 0,
  });

  useEffect(() => {
    const restController = new AbortController();
    let socket: WebSocket | undefined;
    let reconnectTimer: number | undefined;
    let watchdog: number | undefined;
    let reconnectAttempt = 0;
    let disposed = false;
    const recoverTickerToReact = (next: BinanceFuturesTicker, receivedAt: number) => {
      if (disposed || next.apiSymbol !== apiSymbol) return;
      setTicker((current) => current ? { ...current, ...next } : next);
      setMarketPair((current) => current?.apiSymbol === next.apiSymbol
        ? current
        : tradingPairFromFuturesMarket(selectedContractRef.current, next, []));
      setUnavailablePrimaryData((current) => current.includes("giá 24h")
        ? current.filter((label) => label !== "giá 24h")
        : current);
      if (primaryDataUnavailableRef.current) {
        primaryDataUnavailableRef.current = false;
        setMarketError("Chưa nhận được dữ liệu nến.");
      }
      setLastUpdated(receivedAt);
    };
    const apply = (next: BinanceFuturesTicker) => {
      if (disposed || next.apiSymbol !== apiSymbol) return;
      const receivedAt = Date.now();
      const shouldRecoverReactState = tickerUnavailableRef.current || primaryDataUnavailableRef.current;
      latestRealtimeTickerRef.current = { ticker: next, receivedAt };
      tickerUnavailableRef.current = false;
      liveMarketStore.publishTicker(next, receivedAt);
      // Normal live ticks stop here. Header/chart/tools/Sidekick subscribe to
      // the external store, while the analysis tree changes only for official
      // history or a real degraded-feed recovery.
      if (shouldRecoverReactState) recoverTickerToReact(next, receivedAt);
    };
    const poll = async (): Promise<boolean> => {
      if (disposed) return false;
      try {
        const next = await fetchFuturesTicker(apiSymbol, { signal: restController.signal });
        if (!disposed) apply(next);
        return true;
      } catch {
        // The next scheduled poll or websocket reconnect retries the request.
        return false;
      }
    };
    const poller = createAdaptiveMarketPoller(poll);
    const startPolling = (immediate = false) => poller.start(immediate);
    const stopPolling = () => poller.stop();
    const onVisibilityChange = () => poller.reschedule();
    const resetWatchdog = () => {
      if (watchdog !== undefined) window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => {
        if (!disposed && socket?.readyState === WebSocket.OPEN) socket.close(4000, "ticker timeout");
      }, LIVE_TICKER_WATCHDOG_MS);
    };
    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== undefined) return;
      const delay = reconnectDelayMs(reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = undefined;
        connect();
      }, delay);
    };
    const connect = () => {
      const streamUrl = binanceFuturesMarketRawStreamUrl(`${apiSymbol}@ticker`);
      if (disposed || !streamUrl || typeof WebSocket === "undefined") return startPolling(true);
      try { socket = new WebSocket(streamUrl); } catch { return startPolling(true); }
      // Keep a low-rate REST fallback armed until a valid stream event proves
      // that the connection is carrying usable market data.
      startPolling();
      socket.onopen = () => { if (!disposed) { reconnectAttempt = 0; setSocketConnected(true); resetWatchdog(); } };
      socket.onmessage = (event) => { const next = parseBinanceTickerStream(apiSymbol, event.data); if (next && !disposed) { reconnectAttempt = 0; resetWatchdog(); stopPolling(); apply(next); } };
      socket.onerror = () => { if (socket?.readyState === WebSocket.OPEN) socket.close(); };
      socket.onclose = () => {
        if (!disposed) {
          setSocketConnected(false);
          startPolling();
          scheduleReconnect();
        }
      };
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibilityChange);
    setSocketConnected(false);
    connect();
    return () => {
      disposed = true;
      restController.abort();
      stopPolling();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibilityChange);
      if (watchdog !== undefined) window.clearTimeout(watchdog);
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "cleanup");
    };
  }, [apiSymbol]);

  useEffect(() => {
    const controller = new AbortController();
    let socket: WebSocket | undefined;
    let reconnectTimer: number | undefined;
    let watchdog: number | undefined;
    let reconnectAttempt = 0;
    let historyRefreshInFlight = false;
    let pendingHistoryRefreshOpenTime: number | undefined;
    let disposed = false;
    let lastSeenOpenTime: number | undefined;
    let lastFinalizedOpenTime: number | undefined;
    const interval = binanceIntervalByTimeframe[timeframe];
    const refreshClosedHistory = (observedOpenTime: number) => {
      if (disposed) return;
      pendingHistoryRefreshOpenTime = Math.max(
        pendingHistoryRefreshOpenTime ?? observedOpenTime,
        observedOpenTime,
      );
      if (historyRefreshInFlight) return;
      historyRefreshInFlight = true;
      void (async () => {
        try {
          while (!disposed && pendingHistoryRefreshOpenTime !== undefined) {
            const targetOpenTime = pendingHistoryRefreshOpenTime;
            pendingHistoryRefreshOpenTime = undefined;
            try {
              const currentClosed = marketDataStore.getSnapshot(primarySeriesKey).closed;
              const range = missingClosedKlineBackfillRange(
                currentClosed,
                targetOpenTime,
                intervalDurationMs[timeframe],
              );
              if (range) {
                const closed = await fetchHistoricalFuturesKlines({
                  apiSymbol,
                  interval,
                  startTime: range.startTime,
                  endTime: range.endTime,
                  limit: 1_500,
                  signal: controller.signal,
                });
                if (!disposed) {
                  marketDataStore.mergeClosed(primarySeriesKey, closed, { source: "BACKFILL", limit: 1_000 });
                }
              } else if (currentClosed.length === 0) {
                // A stream can begin before the first REST history request finishes.
                // Seed a bounded official history in that exceptional case instead of
                // leaving the chart permanently empty.
                await marketDataStore.ensureHistory(primarySeriesKey, {
                  limit: 1_000,
                  signal: controller.signal,
                });
              }
            } catch {
              // A newer queued boundary is still attempted before yielding.
            }
          }
        } finally {
          historyRefreshInFlight = false;
        }
      })();
    };
    const applyRunning = (next: BinanceFuturesKline) => {
      const isNewObservedOpenTime = lastSeenOpenTime === undefined || next.openTime > lastSeenOpenTime;
      if (isNewObservedOpenTime) refreshClosedHistory(next.openTime);
      if (next.isClosed === true) {
        marketDataStore.setRunning(primarySeriesKey, next, "WS");
        setMarketPair((current) => current ?? tradingPairFromFuturesMarket(selectedContractRef.current, undefined, [next]));
        if (primaryDataUnavailableRef.current) {
          primaryDataUnavailableRef.current = false;
          setMarketError(undefined);
        } else {
          setMarketError((current) => current === "Chưa nhận được dữ liệu nến." ? undefined : current);
        }
        setLastUpdated(Date.now());
        lastFinalizedOpenTime = Math.max(lastFinalizedOpenTime ?? next.openTime, next.openTime);
        lastSeenOpenTime = Math.max(lastSeenOpenTime ?? next.openTime, next.openTime);
      } else {
        if (
          (lastSeenOpenTime !== undefined && next.openTime < lastSeenOpenTime)
          || (lastFinalizedOpenTime !== undefined && next.openTime <= lastFinalizedOpenTime)
        ) return;
        marketDataStore.setRunning(primarySeriesKey, next, "WS");
        lastSeenOpenTime = next.openTime;
      }
    };
    const refresh = async (): Promise<boolean> => {
      if (disposed) return false;
      try {
        const next = await fetchFuturesRunningKline(apiSymbol, interval, { signal: controller.signal });
        if (!disposed && next) applyRunning(next);
        return true;
      } catch {
        // The next scheduled poll or websocket reconnect retries the request.
        return false;
      }
    };
    const poller = createAdaptiveMarketPoller(refresh);
    const startPolling = (immediate = false) => poller.start(immediate);
    const stopPolling = () => poller.stop();
    const onVisibilityChange = () => poller.reschedule();
    const resetWatchdog = () => {
      if (watchdog !== undefined) window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => {
        if (!disposed && socket?.readyState === WebSocket.OPEN) socket.close(4000, "kline timeout");
      }, KLINE_WATCHDOG_MS);
    };
    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== undefined) return;
      const delay = reconnectDelayMs(reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = undefined;
        connect();
      }, delay);
    };
    const connect = () => {
      const streamUrl = binanceFuturesMarketRawStreamUrl(`${apiSymbol}@kline_${interval}`);
      if (disposed || !streamUrl || typeof WebSocket === "undefined") return startPolling();
      try { socket = new WebSocket(streamUrl); }
      catch { startPolling(true); return; }
      // Keep REST polling until the first valid stream event. A websocket can
      // open successfully and still remain silent in restrictive browsers.
      socket.onopen = () => { if (!disposed) { reconnectAttempt = 0; resetWatchdog(); } };
      socket.onmessage = (event) => {
        const next = parseBinanceKlineStream(apiSymbol, interval, event.data);
        if (next && !disposed) { reconnectAttempt = 0; resetWatchdog(); stopPolling(); applyRunning(next); }
      };
      socket.onerror = () => { if (socket?.readyState === WebSocket.OPEN) socket.close(); };
      socket.onclose = () => {
        if (!disposed) { startPolling(); scheduleReconnect(); }
      };
    };
    // Seed and refresh the forming candle while the socket connects. The first
    // valid websocket event takes over and stops this adaptive REST fallback.
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibilityChange);
    startPolling(true);
    connect();
    return () => {
      disposed = true;
      stopPolling();
      controller.abort();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibilityChange);
      if (watchdog !== undefined) window.clearTimeout(watchdog);
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "cleanup");
    };
  }, [apiSymbol, primarySeriesKey, timeframe]);

  const current = dataIdentity === requestedIdentity;
  const currentDaily = dailySeries.key.apiSymbol === apiSymbol;
  const dailyKlines = dailySeries.closed;
  const dailyWarning = dailySeries.error
    ? "Không tải được nến ngày để tính Pivot."
    : dailySeries.status === "ready" && dailyKlines.length === 0
      ? "Chưa có nến ngày để tính Pivot."
      : undefined;
  const refreshDailyKlines = useCallback(() => setDailyAttempt((value) => value + 1), []);
  const primaryWarning = unavailablePrimaryData.length > 0
    ? `Chưa tải được một phần dữ liệu: ${unavailablePrimaryData.join(", ")}.`
    : undefined;
  const marketWarning = [current ? primaryWarning : undefined, currentDaily ? dailyWarning : undefined].filter((value): value is string => Boolean(value)).join(" ") || undefined;
  const closedMarketPair = useMemo(() => {
    if (!current || !marketPair) return null;
    const latestClosedPrice = primarySeries.closed.at(-1)?.close;
    return latestClosedPrice !== undefined && Number.isFinite(latestClosedPrice) && latestClosedPrice > 0
      ? { ...marketPair, currentPrice: latestClosedPrice }
      : marketPair;
  }, [current, marketPair, primarySeries.closed]);

  return {
    marketLoading: current ? marketLoading : true,
    marketError: current ? marketError : undefined,
    marketWarning,
    retryMarket: () => setMarketAttempt((value) => value + 1),
    refreshDailyKlines,
    marketPair: closedMarketPair,
    klines: current ? primarySeries.closed : [],
    ticker: current ? ticker : undefined,
    socketConnected: current ? socketConnected : false,
    premiumIndex: current ? premiumIndex : undefined,
    openInterest: current ? openInterest : undefined,
    longShortRatio: current ? longShortRatio : undefined,
    lastUpdated: current ? lastUpdated : undefined,
    dailyKlines: currentDaily ? dailyKlines : [],
  };
}
