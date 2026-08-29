import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchFuturesTicker } from "@/api/binanceFutures";
import {
  binanceFuturesMarketCombinedStreamUrl,
  parseBinanceTickerEvent,
} from "@/features/market/binance-stream";
import {
  LIVE_MARKET_UPDATE_INTERVAL_MS,
  MARKET_FALLBACK_POLL_INTERVAL_MS,
  reconnectDelayMs,
} from "@/features/market/market-scheduling";
import {
  cancelDemoOrder,
  closeDemoPosition,
  createDemoFuturesAccount,
  demoAccountMetrics,
  loadDemoFuturesAccount,
  placeDemoOrder,
  processDemoMarketTick,
  saveDemoFuturesAccount,
  DEMO_FUTURES_STORAGE_KEY,
  isDemoFuturesAccount,
  type DemoCloseReason,
  type DemoFuturesAccount,
  type PlaceDemoOrderInput,
} from "./demoFuturesEngine";
import {
  clearDemoFuturesLocalAuthority,
  DEMO_FUTURES_LOCAL_AUTHORITY_KEY,
  enableDemoFuturesLocalAuthority,
  hasDemoFuturesLocalAuthority,
} from "./demoFuturesAuthority";
import type { RemoteDemoAccountResponse, SupabaseDemoFuturesBackend } from "./remoteDemoFutures";

type DemoCloudModule = {
  ensureSupabaseSession: typeof import("@/backend/supabaseClient")["ensureSupabaseSession"];
  SupabaseDemoFuturesBackend: typeof import("./remoteDemoFutures")["SupabaseDemoFuturesBackend"];
};

let cloudModuleLoader: Promise<DemoCloudModule> | undefined;

function loadDemoCloudModule(): Promise<DemoCloudModule> {
  if (cloudModuleLoader) return cloudModuleLoader;
  const loading = Promise.all([
    import("@/backend/supabaseClient"),
    import("./remoteDemoFutures"),
  ]).then(([auth, remote]) => ({
    ensureSupabaseSession: auth.ensureSupabaseSession,
    SupabaseDemoFuturesBackend: remote.SupabaseDemoFuturesBackend,
  }));
  cloudModuleLoader = loading;
  void loading.catch(() => {
    if (cloudModuleLoader === loading) cloudModuleLoader = undefined;
  });
  return loading;
}

export interface DemoLocalOnlyTransactionResult<T> {
  account: DemoFuturesAccount;
  value: T;
}

export interface DemoFuturesCommands {
  applyMarketTick: (symbol: string, markPrice: number) => void;
  placeOrder: (input: PlaceDemoOrderInput) => "FILLED" | "OPEN" | "EXPIRED";
  cancelOrder: (orderId: string) => void;
  closePosition: (positionId: string, price: number, reason?: DemoCloseReason) => void;
  runLocalOnlyTransaction: <T>(operation: (account: DemoFuturesAccount) => DemoLocalOnlyTransactionResult<T>) => T;
  resetAccount: () => void;
}

export interface DemoFuturesController extends DemoFuturesCommands {
  account: DemoFuturesAccount;
  metrics: ReturnType<typeof demoAccountMetrics>;
}

/**
 * The selected dashboard market already supplies live ticks. Held positions
 * and pending orders for other symbols need a background source so their
 * TP/SL/fill/liquidation logic does not freeze after a symbol switch. One
 * combined WebSocket carries all held symbols; REST is a delayed
 * disconnected/incomplete-feed fallback.
 */
export const DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS = MARKET_FALLBACK_POLL_INTERVAL_MS;
/** Mark prices are volatile; avoid serializing the full paper account per tick. */
export const DEMO_MARK_PERSIST_DEBOUNCE_MS = 250;
const DEMO_BACKGROUND_TICKER_STALE_AFTER_MS = LIVE_MARKET_UPDATE_INTERVAL_MS * 10;

function initialAccount(): DemoFuturesAccount {
  return typeof localStorage === "undefined" ? createDemoFuturesAccount() : loadDemoFuturesAccount(localStorage);
}

function hasDemoActivity(account: DemoFuturesAccount): boolean {
  return account.positions.length > 0
    || account.openOrders.length > 0
    || account.trades.length > 0
    || (account.fundingPayments?.length ?? 0) > 0
    || account.availableBalance !== 10_000;
}

function sameReferenceArray(left: readonly unknown[], right: readonly unknown[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

/** Returns true when a tick changed only the volatile mark-price snapshot. */
function hasStructuralAccountChange(previous: DemoFuturesAccount, next: DemoFuturesAccount): boolean {
  return previous.availableBalance !== next.availableBalance
    || previous.nextSequence !== next.nextSequence
    || !sameReferenceArray(previous.positions, next.positions)
    || !sameReferenceArray(previous.openOrders, next.openOrders)
    || !sameReferenceArray(previous.trades, next.trades)
    || !sameReferenceArray(previous.fundingPayments ?? [], next.fundingPayments ?? [])
    || previous.contractPrices !== next.contractPrices
    || previous.indexPrices !== next.indexPrices
    || previous.fundingRates !== next.fundingRates
    || previous.lastFundingTimes !== next.lastFundingTimes
    || previous.nextFundingTimes !== next.nextFundingTimes;
}

export function activeDemoTickerSymbols(account: DemoFuturesAccount, selectedSymbol: string): readonly string[] {
  const normalizedSelected = selectedSymbol.trim().toUpperCase();
  return [...new Set([
    ...account.positions.map((position) => position.symbol),
    ...account.openOrders.map((order) => order.symbol),
  ])]
    .filter((symbol) => symbol !== normalizedSelected)
    .sort();
}

/** Visible for regression tests and to keep stream names deterministic. */
export function demoTickerCombinedStreamUrl(symbols: readonly string[]): string | undefined {
  return binanceFuturesMarketCombinedStreamUrl(symbols.map((symbol) => `${symbol}@ticker`));
}

export function useDemoFutures(symbol: string, markPrice: number): DemoFuturesController {
  const [account, setAccount] = useState<DemoFuturesAccount>(initialAccount);
  // Event handlers can run more than once before React commits a render. Keep
  // the canonical in-memory account in a ref so two quick orders (or a tick
  // arriving between them) are both applied to the immediately preceding
  // account instead of overwriting one another through a stale closure.
  const accountRef = useRef(account);
  const cloudBackendRef = useRef<InstanceType<typeof SupabaseDemoFuturesBackend>>();
  const cloudQueueRef = useRef<Promise<void>>(Promise.resolve());
  const cloudEnabledRef = useRef(false);
  const localOnlyAuthorityRef = useRef(hasDemoFuturesLocalAuthority());
  const localRevisionRef = useRef(0);
  const persistTimerRef = useRef<number | undefined>();
  const persistPendingRef = useRef(false);
  const persistAccount = useCallback((next: DemoFuturesAccount) => {
    if (typeof localStorage !== "undefined") saveDemoFuturesAccount(next, localStorage);
  }, []);
  const cancelScheduledPersist = useCallback(() => {
    if (persistTimerRef.current !== undefined && typeof window !== "undefined") {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = undefined;
    persistPendingRef.current = false;
  }, []);
  const flushScheduledPersist = useCallback(() => {
    const shouldPersist = persistPendingRef.current;
    cancelScheduledPersist();
    if (shouldPersist) persistAccount(accountRef.current);
  }, [cancelScheduledPersist, persistAccount]);
  const schedulePersist = useCallback(() => {
    persistPendingRef.current = true;
    if (typeof window === "undefined") {
      persistPendingRef.current = false;
      persistAccount(accountRef.current);
      return;
    }
    if (persistTimerRef.current !== undefined) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = undefined;
      if (!persistPendingRef.current) return;
      persistPendingRef.current = false;
      persistAccount(accountRef.current);
    }, DEMO_MARK_PERSIST_DEBOUNCE_MS);
  }, [persistAccount]);
  const commitAccount = useCallback((next: DemoFuturesAccount, persistImmediately = true) => {
    localRevisionRef.current += 1;
    accountRef.current = next;
    if (persistImmediately) {
      // Write before React schedules a render so a just-submitted order is
      // safe if the user immediately changes tab or reloads. This also
      // folds any pending mark-only update into the structural write.
      cancelScheduledPersist();
      persistAccount(next);
    } else {
      schedulePersist();
    }
    setAccount(next);
  }, [cancelScheduledPersist, persistAccount, schedulePersist]);

  const adoptCloudAccount = useCallback((next: DemoFuturesAccount) => {
    if (localOnlyAuthorityRef.current) return;
    accountRef.current = next;
    cancelScheduledPersist();
    persistAccount(next);
    setAccount(next);
  }, [cancelScheduledPersist, persistAccount]);

  const queueCloudOperation = useCallback((operation: (backend: InstanceType<typeof SupabaseDemoFuturesBackend>) => Promise<RemoteDemoAccountResponse>, revision: number) => {
    if (localOnlyAuthorityRef.current || !cloudEnabledRef.current || !cloudBackendRef.current) return;
    cloudQueueRef.current = cloudQueueRef.current
      .then(async () => {
        try {
          const backend = cloudBackendRef.current;
          if (localOnlyAuthorityRef.current || !cloudEnabledRef.current || !backend) return;
          const response = await operation(backend);
          // Ignore an older response if a newer local action already exists;
          // the queued newer operation will publish the authoritative state.
          if (!localOnlyAuthorityRef.current && revision === localRevisionRef.current) adoptCloudAccount(response.account);
        } catch {
          // Local persistence remains the safe fallback when the cloud is
          // unavailable or its session expires.
        }
      })
      .catch(() => undefined);
  }, [adoptCloudAccount]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const flush = () => {
      cancelScheduledPersist();
      persistAccount(accountRef.current);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === DEMO_FUTURES_LOCAL_AUTHORITY_KEY) {
        localOnlyAuthorityRef.current = event.newValue === "STRATEGY_BOT";
        if (localOnlyAuthorityRef.current) cloudEnabledRef.current = false;
        return;
      }
      if (event.key !== DEMO_FUTURES_STORAGE_KEY || !event.newValue || localOnlyAuthorityRef.current) return;
      try {
        const parsed: unknown = JSON.parse(event.newValue);
        if (!isDemoFuturesAccount(parsed)) return;
        cancelScheduledPersist();
        accountRef.current = parsed;
        setAccount(parsed);
      } catch {
        // Ignore a partial/corrupt write from another tab.
      }
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("storage", onStorage);
      flushScheduledPersist();
    };
  }, [cancelScheduledPersist, flushScheduledPersist, persistAccount]);

  useEffect(() => {
    let active = true;
    const loadCloudAccount = async () => {
      if (localOnlyAuthorityRef.current) {
        cloudEnabledRef.current = false;
        return;
      }
      const revisionAtStart = localRevisionRef.current;
      const { ensureSupabaseSession, SupabaseDemoFuturesBackend } = await loadDemoCloudModule();
      if (!active || localOnlyAuthorityRef.current) return;
      const session = await ensureSupabaseSession();
      if (!active || !session || localOnlyAuthorityRef.current) return;
      try {
        const backend = new SupabaseDemoFuturesBackend();
        cloudBackendRef.current = backend;
        const response = await backend.account();
        if (!active || localOnlyAuthorityRef.current) return;
        const local = accountRef.current;
        if (revisionAtStart !== localRevisionRef.current) {
          cloudEnabledRef.current = false;
          return;
        }
        cloudEnabledRef.current = true;
        if (hasDemoActivity(response.account) || !hasDemoActivity(local)) {
          adoptCloudAccount(response.account);
        } else {
          // Migrate an existing local wallet into a brand-new cloud account;
          // never overwrite a non-empty cloud wallet with local state.
          const migrated = await backend.sync(local, response.version).catch(() => undefined);
          if (active && migrated && !localOnlyAuthorityRef.current) adoptCloudAccount(migrated.account);
          else cloudEnabledRef.current = false;
        }
      } catch {
        // Anonymous Auth/backend secrets may be disabled; stay local-only.
      }
    };
    void loadCloudAccount().catch(() => {
      // A missing cloud chunk or disabled auth leaves the local paper wallet usable.
      cloudEnabledRef.current = false;
    });
    return () => { active = false; };
  }, [adoptCloudAccount]);

  const applyMarketTick = useCallback((nextSymbol: string, nextMarkPrice: number) => {
    if (!Number.isFinite(nextMarkPrice) || nextMarkPrice <= 0) return;
    const previous = accountRef.current;
    const normalizedSymbol = nextSymbol.trim().toUpperCase();
    // The dashboard supplies live ticks even when the paper account has no
    // position or order for that market. Nothing in the demo state can react
    // to those ticks, so avoid cloning, persisting, and publishing the account.
    const hasPosition = previous.positions.some((position) => position.symbol === normalizedSymbol);
    const hasOpenOrder = previous.openOrders.some((order) => order.symbol === normalizedSymbol);
    if (!hasPosition && !hasOpenOrder) return;
    // A held position without a pending order cannot change state on an
    // identical mark after its exits have already been evaluated. The
    // selected-symbol stream and the background held-symbol stream can both
    // deliver that same tick, so avoid cloning and persisting the account
    // twice. Keep pending orders eligible: a newly placed order may need to
    // fill at the current mark.
    if (!hasOpenOrder && previous.markPrices[normalizedSymbol] === nextMarkPrice) return;
    const next = processDemoMarketTick(previous, nextSymbol, nextMarkPrice);
    if (next === previous) return;
    const causedClose = next.trades.length > previous.trades.length || next.positions.length < previous.positions.length;
    commitAccount(next, hasStructuralAccountChange(previous, next));
    if (causedClose) queueCloudOperation((backend) => backend.processTick(nextSymbol), localRevisionRef.current);
  }, [commitAccount, queueCloudOperation]);

  useEffect(() => {
    applyMarketTick(symbol, markPrice);
  }, [applyMarketTick, markPrice, symbol]);

  const backgroundSymbols = useMemo(
    () => activeDemoTickerSymbols(account, symbol),
    [account, symbol],
  );
  const backgroundSymbolsKey = backgroundSymbols.join(",");

  useEffect(() => {
    if (!backgroundSymbolsKey) return undefined;
    const heldSymbols = backgroundSymbolsKey.split(",");
    const heldSymbolSet = new Set(heldSymbols);
    let streamSymbolsAwaitingFirstTick = new Set(heldSymbols);
    let streamReceivedAt = new Map<string, number>();
    const restController = new AbortController();
    let socket: WebSocket | undefined;
    let reconnectTimer: number | undefined;
    let pollingTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let livenessTimer: number | undefined;
    let watchdog: number | undefined;
    let reconnectAttempt = 0;
    let streamOpen = false;
    let disposed = false;
    let inFlight = false;

    const refreshRest = async (symbols = heldSymbols) => {
      if (disposed || inFlight || symbols.length === 0) return;
      inFlight = true;
      const requestedAt = Date.now();
      try {
        const results = await Promise.allSettled(symbols.map((heldSymbol) => (
          fetchFuturesTicker(heldSymbol, { signal: restController.signal })
        )));
        if (disposed || restController.signal.aborted) return;
        for (const result of results) {
          if (result.status !== "fulfilled" || !heldSymbolSet.has(result.value.apiSymbol)) continue;
          // A REST response has no exchange event sequence. Never let it
          // overwrite a WebSocket tick received after this request began:
          // that could falsely trigger a demo TP/SL from an older price.
          const liveReceivedAt = streamReceivedAt.get(result.value.apiSymbol);
          if (streamOpen && liveReceivedAt !== undefined && liveReceivedAt > requestedAt) continue;
          applyMarketTick(result.value.apiSymbol, result.value.lastPrice);
        }
      } finally {
        inFlight = false;
      }
    };

    const startPolling = () => {
      if (pollingTimer !== undefined) return;
      void refreshRest();
      pollingTimer = window.setInterval(() => void refreshRest(), DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS);
    };
    const stopPolling = () => {
      if (pollingTimer !== undefined) window.clearInterval(pollingTimer);
      pollingTimer = undefined;
    };
    const stopFallbackTimer = () => {
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      fallbackTimer = undefined;
    };
    const stopLivenessTimer = () => {
      if (livenessTimer !== undefined) window.clearInterval(livenessTimer);
      livenessTimer = undefined;
    };
    const refreshStaleStreamMembers = (activeSocket: WebSocket) => {
      if (disposed || !streamOpen || socket !== activeSocket) return;
      const now = Date.now();
      const staleSymbols = heldSymbols.filter((heldSymbol) => {
        const receivedAt = streamReceivedAt.get(heldSymbol);
        return receivedAt === undefined || now - receivedAt >= DEMO_BACKGROUND_TICKER_STALE_AFTER_MS;
      });
      void refreshRest(staleSymbols);
    };
    const scheduleFallback = (activeSocket: WebSocket) => {
      if (fallbackTimer !== undefined) return;
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = undefined;
        // A stream that did open should only repair members that have not
        // published. If it never opened, switch the whole held account to
        // the degraded transport instead.
        if (socket !== activeSocket) return;
        if (streamOpen) refreshStaleStreamMembers(activeSocket);
        else startPolling();
      }, DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS);
    };
    const resetWatchdog = (activeSocket: WebSocket) => {
      if (watchdog !== undefined) window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => {
        if (!disposed && socket === activeSocket && activeSocket.readyState === WebSocket.OPEN) {
          activeSocket.close(4000, "demo ticker timeout");
        }
      }, DEMO_BACKGROUND_TICKER_STALE_AFTER_MS);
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
      const streamUrl = demoTickerCombinedStreamUrl(heldSymbols);
      if (disposed || !streamUrl || typeof WebSocket === "undefined") {
        startPolling();
        return;
      }
      let nextSocket: WebSocket;
      try {
        nextSocket = new WebSocket(streamUrl);
      } catch {
        startPolling();
        scheduleReconnect();
        return;
      }
      socket = nextSocket;
      streamOpen = false;
      streamSymbolsAwaitingFirstTick = new Set(heldSymbols);
      streamReceivedAt = new Map<string, number>();
      // A connection may hang in CONNECTING without emitting an error. Do not
      // let that freeze paper fills forever, but give a healthy stream enough
      // time to deliver before issuing any REST request.
      scheduleFallback(nextSocket);
      nextSocket.onopen = () => {
        if (disposed || socket !== nextSocket) return;
        streamOpen = true;
        reconnectAttempt = 0;
        resetWatchdog(nextSocket);
        if (livenessTimer === undefined) {
          livenessTimer = window.setInterval(
            () => refreshStaleStreamMembers(nextSocket),
            DEMO_BACKGROUND_TICKER_POLL_INTERVAL_MS,
          );
        }
      };
      nextSocket.onmessage = (event) => {
        const ticker = parseBinanceTickerEvent(event.data);
        if (!ticker || disposed || socket !== nextSocket || !heldSymbolSet.has(ticker.apiSymbol)) return;
        reconnectAttempt = 0;
        resetWatchdog(nextSocket);
        streamReceivedAt.set(ticker.apiSymbol, Date.now());
        // Do not drop REST fallback until every held symbol has produced a
        // valid event. A malformed/incomplete combined subscription must not
        // silently freeze a subset of the paper account.
        streamSymbolsAwaitingFirstTick.delete(ticker.apiSymbol);
        if (streamSymbolsAwaitingFirstTick.size === 0) {
          stopFallbackTimer();
          stopPolling();
        }
        applyMarketTick(ticker.apiSymbol, ticker.lastPrice);
      };
      nextSocket.onerror = () => {
        if (socket === nextSocket && nextSocket.readyState === WebSocket.OPEN) nextSocket.close();
      };
      nextSocket.onclose = () => {
        if (disposed || socket !== nextSocket) return;
        streamOpen = false;
        socket = undefined;
        stopFallbackTimer();
        stopLivenessTimer();
        startPolling();
        scheduleReconnect();
      };
    };

    connect();
    return () => {
      disposed = true;
      restController.abort();
      stopPolling();
      stopFallbackTimer();
      stopLivenessTimer();
      if (watchdog !== undefined) window.clearTimeout(watchdog);
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "cleanup");
    };
  }, [applyMarketTick, backgroundSymbolsKey]);

  const placeOrder = useCallback((input: PlaceDemoOrderInput) => {
    const result = placeDemoOrder(accountRef.current, input);
    commitAccount(result.account);
    const { markPrice: _markPrice, now: _now, ...remoteInput } = input;
    queueCloudOperation((backend) => backend.placeOrder(remoteInput), localRevisionRef.current);
    return result.status;
  }, [commitAccount, queueCloudOperation]);

  const cancelOrder = useCallback((orderId: string) => {
    commitAccount(cancelDemoOrder(accountRef.current, orderId));
    queueCloudOperation((backend) => backend.cancelOrder(orderId), localRevisionRef.current);
  }, [commitAccount, queueCloudOperation]);

  const closePosition = useCallback((positionId: string, price: number, reason: DemoCloseReason = "MANUAL") => {
    commitAccount(closeDemoPosition(accountRef.current, positionId, price, reason));
    queueCloudOperation((backend) => backend.closePosition(positionId, reason), localRevisionRef.current);
  }, [commitAccount, queueCloudOperation]);

  const runLocalOnlyTransaction: DemoFuturesCommands["runLocalOnlyTransaction"] = useCallback((operation) => {
    const previous = accountRef.current;
    const result = operation(previous);
    if (!result || !isDemoFuturesAccount(result.account)) {
      throw new Error("Local-only paper transaction returned an invalid account");
    }
    if (result.account !== previous) {
      localOnlyAuthorityRef.current = true;
      enableDemoFuturesLocalAuthority();
      cloudEnabledRef.current = false;
      commitAccount(result.account);
    }
    return result.value;
  }, [commitAccount]);

  const resetAccount = useCallback(() => {
    localOnlyAuthorityRef.current = false;
    clearDemoFuturesLocalAuthority();
    if (cloudBackendRef.current) cloudEnabledRef.current = true;
    commitAccount(createDemoFuturesAccount());
    queueCloudOperation((backend) => backend.reset(), localRevisionRef.current);
  }, [commitAccount, queueCloudOperation]);
  const metrics = useMemo(() => demoAccountMetrics(account), [account]);

  return { account, metrics, applyMarketTick, placeOrder, cancelOrder, closePosition, runLocalOnlyTransaction, resetAccount };
}
