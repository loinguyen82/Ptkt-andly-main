import {
  liveMarketStore,
  normalizeLiveApiSymbol,
  type LiveMarketSnapshot,
} from "@/features/market/live-market-store";

type LiveSnapshotReader = {
  getSnapshot(apiSymbol: string): LiveMarketSnapshot;
};

/**
 * The paper runtime has one authoritative high-frequency market lane: the
 * external live market store. Legacy dashboard callers may still submit the
 * confirmed-close analysis price. Once a live ticker exists for the symbol,
 * reject any different mark so a closed candle cannot overwrite a newer tick
 * and accidentally trigger/fill TP, SL or pending orders at a stale price.
 */
export function shouldForwardPortfolioMarketTick(
  apiSymbol: string,
  markPrice: number,
  store: LiveSnapshotReader = liveMarketStore,
): boolean {
  const normalized = normalizeLiveApiSymbol(apiSymbol);
  if (!normalized || !Number.isFinite(markPrice) || markPrice <= 0) return false;

  const livePrice = store.getSnapshot(normalized).ticker?.lastPrice;
  if (livePrice === undefined || !Number.isFinite(livePrice) || livePrice <= 0) return true;

  return livePrice === markPrice;
}
