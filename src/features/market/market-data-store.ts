import {
  fetchFuturesKlines,
  type BinanceFuturesKline,
} from "@/api/binanceFutures";

export const MARKET_DATA_CACHE_TTL_MS = 5_000;
export const MARKET_DATA_STORE_MAX_ENTRIES = 64;
const MARKET_DATA_MAX_RETAINED_KLINES = 1_500;

export interface MarketSeriesKey {
  apiSymbol: string;
  interval: string;
  id: string;
}

export type MarketSeriesStatus = "idle" | "loading" | "ready" | "error";
export type MarketSeriesSource = "REST" | "WS" | "BACKFILL" | "MIXED";

export interface MarketDataError {
  code: string;
  message: string;
  retryable: boolean;
  at: number;
}

export interface MarketSeriesSnapshot {
  key: MarketSeriesKey;
  closed: readonly BinanceFuturesKline[];
  running?: BinanceFuturesKline;
  status: MarketSeriesStatus;
  isRefreshing: boolean;
  error?: MarketDataError;
  lastSuccessfulAt?: number;
  lastAttemptAt?: number;
  lastSource?: MarketSeriesSource;
  retainedLimit: number;
  revision: number;
  /** History/status revision; forming-candle updates leave this unchanged. */
  historyRevision: number;
}

export interface EnsureMarketHistoryOptions {
  limit?: number;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}

interface InFlightHistory {
  limit: number;
  requestId: number;
  promise: Promise<readonly BinanceFuturesKline[]>;
}

interface MarketSeriesEntry {
  snapshot: MarketSeriesSnapshot;
  /** Every listener is retained for LRU pinning; the two channels control notification scope. */
  listeners: Set<() => void>;
  runningListeners: Set<() => void>;
  closedSources: Map<number, Exclude<MarketSeriesSource, "MIXED">>;
  inFlight?: InFlightHistory;
  /** Most recent history request that successfully committed REST data. */
  latestSuccessfulHistoryRequestId: number;
  /**
   * A larger request may supersede the latest request while the older one is
   * still running. Keep all request ids so refresh/eviction state reflects
   * the actual network work rather than only the latest writer.
   */
  activeRequestIds: Set<number>;
}

export interface MarketDataSubscriptionOptions {
  /** History-only consumers can skip notifications for forming-candle updates. */
  includeRunning?: boolean;
}

const sourcePriority: Readonly<Record<Exclude<MarketSeriesSource, "MIXED">, number>> = {
  REST: 1,
  BACKFILL: 2,
  WS: 3,
};

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${label} is required`);
  return normalized;
}

export function createMarketSeriesKey(apiSymbol: string, interval: string): MarketSeriesKey {
  const normalizedSymbol = nonEmpty(apiSymbol, "Market symbol").toUpperCase();
  const normalizedInterval = nonEmpty(interval, "Market interval");
  return {
    apiSymbol: normalizedSymbol,
    interval: normalizedInterval,
    id: `${normalizedSymbol}:${normalizedInterval}`,
  };
}

function safeLimit(limit: number): number {
  if (!Number.isFinite(limit)) throw new Error("Invalid market history limit");
  return Math.min(MARKET_DATA_MAX_RETAINED_KLINES, Math.max(1, Math.trunc(limit)));
}

function safeTimestamp(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : Date.now();
}

function sameKline(left: BinanceFuturesKline | undefined, right: BinanceFuturesKline | undefined): boolean {
  return left !== undefined
    && right !== undefined
    && left.openTime === right.openTime
    && left.closeTime === right.closeTime
    && left.open === right.open
    && left.high === right.high
    && left.low === right.low
    && left.close === right.close
    && left.volume === right.volume
    && left.isClosed === right.isClosed;
}

export function mergeClosedMarketKlines(
  current: readonly BinanceFuturesKline[],
  incoming: readonly BinanceFuturesKline[],
  limit = 1_000,
): BinanceFuturesKline[] {
  if (!Number.isInteger(limit) || limit < 1) throw new Error("Invalid market kline retention limit");
  const byOpenTime = new Map(
    current
      .filter((candle) => candle.isClosed === true)
      .map((candle) => [candle.openTime, candle]),
  );
  for (const candle of incoming) {
    if (candle.isClosed === true) byOpenTime.set(candle.openTime, candle);
  }
  return [...byOpenTime.values()]
    .sort((left, right) => left.openTime - right.openTime)
    .slice(-limit);
}

function emptySnapshot(key: MarketSeriesKey): MarketSeriesSnapshot {
  return {
    key,
    closed: [],
    status: "idle",
    isRefreshing: false,
    retainedLimit: 0,
    revision: 0,
    historyRevision: 0,
  };
}

function abortError(): Error {
  return Object.assign(new Error("Request aborted"), { name: "AbortError" });
}

function forConsumer<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(abortError());
    };
    signal.addEventListener("abort", abort, { once: true });
    void promise.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

export class MarketDataStore {
  private readonly entries = new Map<string, MarketSeriesEntry>();
  private generation = 0;
  private requestSequence = 0;

  constructor(private readonly maximumEntries = MARKET_DATA_STORE_MAX_ENTRIES) {
    if (!Number.isInteger(maximumEntries) || maximumEntries < 1) {
      throw new Error("Market data store requires a positive entry limit");
    }
  }

  getSnapshot(key: MarketSeriesKey): MarketSeriesSnapshot {
    const normalized = createMarketSeriesKey(key.apiSymbol, key.interval);
    const entry = this.ensureEntry(normalized);
    return entry.snapshot;
  }

  subscribe(
    key: MarketSeriesKey,
    listener: () => void,
    options: MarketDataSubscriptionOptions = {},
  ): () => void {
    const normalized = createMarketSeriesKey(key.apiSymbol, key.interval);
    // Attach the listener before the entry becomes eligible for eviction.
    const entry = this.ensureEntry(normalized, false);
    const includeRunning = options.includeRunning ?? true;
    entry.listeners.add(listener);
    if (includeRunning) entry.runningListeners.add(listener);
    this.touch(normalized.id, entry);
    this.prune();
    return () => {
      entry.listeners.delete(listener);
      entry.runningListeners.delete(listener);
      this.prune();
    };
  }

  ensureHistory(
    key: MarketSeriesKey,
    options: EnsureMarketHistoryOptions = {},
  ): Promise<readonly BinanceFuturesKline[]> {
    const requestedLimit = safeLimit(options.limit ?? 500);
    const normalized = createMarketSeriesKey(key.apiSymbol, key.interval);
    // Do not prune a brand-new entry before its request token is registered.
    // With all existing entries pinned, pruning here would evict this entry
    // and split subsequent callers onto a second entry while the first fetch
    // is still running.
    const entry = this.ensureEntry(normalized, false);
    const now = Date.now();
    const generation = this.generation;
    const requestId = ++this.requestSequence;
    this.touch(normalized.id, entry);

    if (
      !options.forceRefresh
      && entry.snapshot.lastSuccessfulAt !== undefined
      && now - entry.snapshot.lastSuccessfulAt <= MARKET_DATA_CACHE_TTL_MS
      && entry.snapshot.retainedLimit >= requestedLimit
    ) {
      this.prune();
      return forConsumer(
        Promise.resolve(entry.snapshot.closed.slice(-requestedLimit)),
        options.signal,
      );
    }

    if (entry.inFlight && entry.inFlight.limit >= requestedLimit) {
      return forConsumer(
        entry.inFlight.promise.then((klines) => klines.slice(-requestedLimit)),
        options.signal,
      );
    }

    const request = Promise.resolve()
      .then(() => fetchFuturesKlines(normalized.apiSymbol, normalized.interval, requestedLimit))
      .then((klines) => {
        entry.activeRequestIds.delete(requestId);
        const isCurrentRequest = entry.inFlight?.requestId === requestId;
        if (isCurrentRequest) entry.inFlight = undefined;
        const newerHistoryAlreadyCommitted = entry.latestSuccessfulHistoryRequestId > requestId;
        if (generation === this.generation && !newerHistoryAlreadyCommitted) {
          entry.latestSuccessfulHistoryRequestId = requestId;
          this.mergeClosed(normalized, klines, {
            source: "REST",
            limit: requestedLimit,
            at: Date.now(),
          });
        }
        this.finishRefreshIfIdle(entry, generation);
        this.prune();
        return klines;
      })
      .catch((error: unknown) => {
        entry.activeRequestIds.delete(requestId);
        if (entry.inFlight?.requestId === requestId) {
          entry.inFlight = undefined;
          this.publish(entry, {
            ...entry.snapshot,
            status: entry.snapshot.closed.length > 0 ? "ready" : "error",
            isRefreshing: entry.activeRequestIds.size > 0,
            error: {
              code: "MARKET_HISTORY_REQUEST_FAILED",
              message: error instanceof Error ? error.message : "Market history request failed",
              retryable: true,
              at: Date.now(),
            },
            revision: entry.snapshot.revision + 1,
            historyRevision: entry.snapshot.historyRevision + 1,
          });
        }
        this.finishRefreshIfIdle(entry, generation);
        this.prune();
        throw error;
      });
    const token = { limit: requestedLimit, requestId, promise: request };
    // Register before publish: listeners may synchronously issue a forced
    // refresh, which must see and coalesce this request.
    entry.activeRequestIds.add(requestId);
    entry.inFlight = token;
    this.publish(entry, {
      ...entry.snapshot,
      status: entry.snapshot.closed.length > 0 ? "ready" : "loading",
      isRefreshing: entry.activeRequestIds.size > 0,
      error: undefined,
      lastAttemptAt: now,
      revision: entry.snapshot.revision + 1,
      historyRevision: entry.snapshot.historyRevision + 1,
    });
    this.prune();

    return forConsumer(
      request.then((klines) => klines.slice(-requestedLimit)),
      options.signal,
    );
  }

  mergeClosed(
    key: MarketSeriesKey,
    candles: readonly BinanceFuturesKline[],
    metadata: { source?: Exclude<MarketSeriesSource, "MIXED">; limit?: number; at?: number } = {},
  ): MarketSeriesSnapshot {
    const normalized = createMarketSeriesKey(key.apiSymbol, key.interval);
    const entry = this.ensureEntry(normalized);
    const source = metadata.source ?? "REST";
    const acceptedCandles = candles.filter((candle) => {
      if (candle.isClosed !== true) return false;
      const previousSource = entry.closedSources.get(candle.openTime);
      return previousSource === undefined || sourcePriority[source] >= sourcePriority[previousSource];
    });
    const nextSource: MarketSeriesSource = entry.snapshot.lastSource && entry.snapshot.lastSource !== source
      ? "MIXED"
      : source;
    const next = {
      ...entry.snapshot,
      closed: mergeClosedMarketKlines(
        entry.snapshot.closed,
        acceptedCandles,
        MARKET_DATA_MAX_RETAINED_KLINES,
      ),
      status: "ready" as const,
      isRefreshing: entry.activeRequestIds.size > 0,
      error: undefined,
      lastSuccessfulAt: safeTimestamp(metadata.at ?? Date.now()),
      lastSource: nextSource,
      retainedLimit: Math.max(entry.snapshot.retainedLimit, safeLimit(metadata.limit ?? Math.max(1, candles.length))),
      revision: entry.snapshot.revision + 1,
      historyRevision: entry.snapshot.historyRevision + 1,
    };
    for (const candle of acceptedCandles) entry.closedSources.set(candle.openTime, source);
    const retainedOpenTimes = new Set(next.closed.map((candle) => candle.openTime));
    for (const openTime of entry.closedSources.keys()) {
      if (!retainedOpenTimes.has(openTime)) entry.closedSources.delete(openTime);
    }
    const latestClosed = next.closed.at(-1);
    next.running = next.running && latestClosed && next.running.openTime > latestClosed.openTime
      ? next.running
      : undefined;
    this.publish(entry, next);
    this.touch(normalized.id, entry);
    this.prune();
    return next;
  }

  setRunning(
    key: MarketSeriesKey,
    candle: BinanceFuturesKline | undefined,
    source: "WS" | "BACKFILL" = "WS",
  ): MarketSeriesSnapshot {
    const normalized = createMarketSeriesKey(key.apiSymbol, key.interval);
    if (candle?.isClosed === true) return this.mergeClosed(normalized, [candle], { source });
    const entry = this.ensureEntry(normalized);
    const latestClosed = entry.snapshot.closed.at(-1);
    if (
      candle
      && (
        (latestClosed !== undefined && candle.openTime <= latestClosed.openTime)
        || (entry.snapshot.running !== undefined && candle.openTime < entry.snapshot.running.openTime)
      )
    ) return entry.snapshot;
    const nextSource = entry.snapshot.lastSource && entry.snapshot.lastSource !== source ? "MIXED" as const : source;
    if (
      (candle === undefined && entry.snapshot.running === undefined)
      || (sameKline(entry.snapshot.running, candle)
        && (entry.snapshot.lastSource === source || entry.snapshot.lastSource === "MIXED"))
    ) return entry.snapshot;
    const next = {
      ...entry.snapshot,
      running: candle,
      lastSource: nextSource,
      revision: entry.snapshot.revision + 1,
      historyRevision: entry.snapshot.historyRevision,
    };
    this.publish(entry, next);
    this.touch(normalized.id, entry);
    return next;
  }

  invalidate(key: MarketSeriesKey): void {
    const normalized = createMarketSeriesKey(key.apiSymbol, key.interval);
    const entry = this.ensureEntry(normalized);
    this.publish(entry, {
      ...entry.snapshot,
      lastSuccessfulAt: undefined,
      revision: entry.snapshot.revision + 1,
      historyRevision: entry.snapshot.historyRevision + 1,
    });
  }

  reset(): void {
    this.generation += 1;
    for (const [id, entry] of this.entries) {
      if (entry.listeners.size === 0) {
        this.entries.delete(id);
        continue;
      }
      entry.inFlight = undefined;
      entry.latestSuccessfulHistoryRequestId = 0;
      entry.activeRequestIds.clear();
      entry.closedSources.clear();
      this.publish(entry, emptySnapshot(entry.snapshot.key));
    }
  }

  size(): number {
    return this.entries.size;
  }

  private ensureEntry(key: MarketSeriesKey, pruneAfterCreate = true): MarketSeriesEntry {
    const normalized = createMarketSeriesKey(key.apiSymbol, key.interval);
    const existing = this.entries.get(normalized.id);
    if (existing) return existing;
    const entry: MarketSeriesEntry = {
      snapshot: emptySnapshot(normalized),
      listeners: new Set<() => void>(),
      runningListeners: new Set<() => void>(),
      closedSources: new Map(),
      latestSuccessfulHistoryRequestId: 0,
      activeRequestIds: new Set(),
    };
    this.entries.set(normalized.id, entry);
    if (pruneAfterCreate) this.prune();
    return entry;
  }

  /**
   * A superseded request still occupies the network until it settles. Once
   * the final request has settled, publish the idle flag if no current writer
   * already did so. This also covers the case where an older request settles
   * after the newer request has already published its result.
   */
  private finishRefreshIfIdle(entry: MarketSeriesEntry, generation: number): void {
    if (
      generation === this.generation
      && entry.activeRequestIds.size === 0
      && entry.inFlight === undefined
      && entry.snapshot.isRefreshing
    ) {
      this.publish(entry, {
        ...entry.snapshot,
        isRefreshing: false,
        revision: entry.snapshot.revision + 1,
        historyRevision: entry.snapshot.historyRevision,
      });
    }
  }

  private publish(entry: MarketSeriesEntry, snapshot: MarketSeriesSnapshot): void {
    const historyChanged = snapshot.historyRevision !== entry.snapshot.historyRevision;
    entry.snapshot = snapshot;
    const listeners = historyChanged ? entry.listeners : entry.runningListeners;
    for (const listener of listeners) listener();
  }

  private touch(id: string, entry: MarketSeriesEntry): void {
    this.entries.delete(id);
    this.entries.set(id, entry);
  }

  private prune(): void {
    while (this.entries.size > this.maximumEntries) {
      const removable = [...this.entries].find(([, entry]) => (
        entry.listeners.size === 0 && entry.activeRequestIds.size === 0
      ));
      if (!removable) return;
      this.entries.delete(removable[0]);
    }
  }
}

export const marketDataStore = new MarketDataStore();