import { useCallback, useSyncExternalStore } from "react";
import type { BinanceFuturesTicker } from "@/api/binanceFutures";

export interface LiveMarketSnapshot {
  apiSymbol: string;
  ticker?: BinanceFuturesTicker;
  receivedAt?: number;
  revision: number;
}

type LiveMarketListener = () => void;
type LiveMarketAllListener = (snapshot: LiveMarketSnapshot) => void;

function normalizeApiSymbol(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "");
}

function finiteTimestamp(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : Date.now();
}

function sameTicker(left: BinanceFuturesTicker | undefined, right: BinanceFuturesTicker): boolean {
  return left !== undefined
    && left.apiSymbol === right.apiSymbol
    && left.lastPrice === right.lastPrice
    && left.priceChangePercent === right.priceChangePercent
    && left.highPrice === right.highPrice
    && left.lowPrice === right.lowPrice
    && left.quoteVolume === right.quoteVolume;
}

export class LiveMarketStore {
  private readonly snapshots = new Map<string, LiveMarketSnapshot>();
  private readonly listeners = new Map<string, Set<LiveMarketListener>>();
  private readonly allListeners = new Set<LiveMarketAllListener>();

  getSnapshot(apiSymbol: string): LiveMarketSnapshot {
    const normalized = normalizeApiSymbol(apiSymbol);
    const existing = this.snapshots.get(normalized);
    if (existing) return existing;
    const created: LiveMarketSnapshot = { apiSymbol: normalized, revision: 0 };
    this.snapshots.set(normalized, created);
    return created;
  }

  getAllSnapshots(): readonly LiveMarketSnapshot[] {
    return [...this.snapshots.values()];
  }

  subscribe(apiSymbol: string, listener: LiveMarketListener): () => void {
    const normalized = normalizeApiSymbol(apiSymbol);
    const listeners = this.listeners.get(normalized) ?? new Set<LiveMarketListener>();
    listeners.add(listener);
    this.listeners.set(normalized, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.listeners.delete(normalized);
    };
  }

  subscribeAll(listener: LiveMarketAllListener): () => void {
    this.allListeners.add(listener);
    return () => this.allListeners.delete(listener);
  }

  publishTicker(ticker: BinanceFuturesTicker, receivedAt = Date.now()): LiveMarketSnapshot {
    const apiSymbol = normalizeApiSymbol(ticker.apiSymbol);
    if (!apiSymbol) throw new Error("Live market ticker requires an API symbol");
    const timestamp = finiteTimestamp(receivedAt);
    const current = this.getSnapshot(apiSymbol);
    if (current.receivedAt !== undefined && timestamp < current.receivedAt) return current;
    if (current.receivedAt === timestamp && sameTicker(current.ticker, ticker)) return current;

    const next: LiveMarketSnapshot = {
      apiSymbol,
      ticker: { ...ticker, apiSymbol },
      receivedAt: timestamp,
      revision: current.revision + 1,
    };
    this.snapshots.set(apiSymbol, next);
    for (const listener of this.listeners.get(apiSymbol) ?? []) listener();
    for (const listener of this.allListeners) listener(next);
    return next;
  }

  reset(apiSymbol?: string): void {
    if (apiSymbol === undefined) {
      this.snapshots.clear();
      for (const listeners of this.listeners.values()) {
        for (const listener of listeners) listener();
      }
      return;
    }
    const normalized = normalizeApiSymbol(apiSymbol);
    this.snapshots.delete(normalized);
    for (const listener of this.listeners.get(normalized) ?? []) listener();
  }
}

export const liveMarketStore = new LiveMarketStore();

export function normalizeLiveApiSymbol(value: string | undefined): string {
  return value ? normalizeApiSymbol(value) : "";
}

export function useLiveMarketSnapshot(apiSymbol: string): LiveMarketSnapshot {
  const normalized = normalizeApiSymbol(apiSymbol);
  const subscribe = useCallback(
    (listener: LiveMarketListener) => liveMarketStore.subscribe(normalized, listener),
    [normalized],
  );
  const getSnapshot = useCallback(
    () => liveMarketStore.getSnapshot(normalized),
    [normalized],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useLiveMarketPrice(apiSymbol: string): number | undefined {
  const normalized = normalizeApiSymbol(apiSymbol);
  const subscribe = useCallback(
    (listener: LiveMarketListener) => liveMarketStore.subscribe(normalized, listener),
    [normalized],
  );
  const getSnapshot = useCallback(
    () => liveMarketStore.getSnapshot(normalized).ticker?.lastPrice,
    [normalized],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
