import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import {
  binanceIntervalByTimeframe,
  timeframes,
  type Timeframe,
} from "@/data/tradingData";
import {
  createMarketSeriesKey,
  marketDataStore,
  type MarketSeriesKey,
} from "@/features/market/market-data-store";
import { fourTabBoundaryLifecycleFacts } from "./fourTabBoundaryLifecycle";
import {
  fourTabStrategyFacts,
  fourTabStrategySnapshotIds,
  strategyScriptCompatibleWithFourTabFacts,
} from "./fourTabStrategyFacts";
import {
  evaluateStrategyScript,
  type StrategyFactHistoryFrame,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "./strategyScript";

const MAX_LIVE_FOUR_TAB_FACT_FRAMES = 128;
const liveFourTabFactHistory = new Map<string, StrategyFactHistoryFrame[]>();

function factHistoryKey(snapshot: FourTabAnalysisSnapshot): string {
  return `${snapshot.symbol.trim().toUpperCase()}:${snapshot.primaryTimeframe.trim()}`;
}

function priorFactHistory(snapshot: FourTabAnalysisSnapshot): StrategyFactHistoryFrame[] {
  return (liveFourTabFactHistory.get(factHistoryKey(snapshot)) ?? [])
    .filter((frame) => frame.candleCutoff < snapshot.asOfCloseTime)
    .map((frame) => ({ ...frame, facts: { ...frame.facts }, snapshotIds: frame.snapshotIds ? [...frame.snapshotIds] : undefined }));
}

function rememberFactFrame(snapshot: FourTabAnalysisSnapshot, frame: StrategyFactHistoryFrame): void {
  const key = factHistoryKey(snapshot);
  const next = [
    ...(liveFourTabFactHistory.get(key) ?? []).filter((item) => item.candleCutoff !== frame.candleCutoff),
    frame,
  ]
    .sort((left, right) => left.candleCutoff - right.candleCutoff)
    .slice(-MAX_LIVE_FOUR_TAB_FACT_FRAMES);
  liveFourTabFactHistory.set(key, next);
}

/** Test/runtime hygiene helper; live history is intentionally in-memory only. */
export function resetFourTabStrategyFactHistory(): void {
  liveFourTabFactHistory.clear();
}

export function evaluateFourTabStrategyScript(
  script: StrategyScript,
  snapshot: FourTabAnalysisSnapshot,
  closedMarketClose: number,
): StrategyScriptEvaluation {
  if (!strategyScriptCompatibleWithFourTabFacts(script)) {
    throw new Error("Strategy Script contains facts outside the protected Four-Tab domain");
  }
  if (!Number.isFinite(closedMarketClose) || closedMarketClose <= 0) {
    throw new Error("Smart Checklist requires the matching closed primary candle price");
  }
  if (!Number.isSafeInteger(snapshot.asOfCloseTime) || snapshot.asOfCloseTime <= 0) {
    throw new Error("Smart Checklist requires a valid Four-Tab closed-candle cutoff");
  }

  const lifecycleFacts = fourTabBoundaryLifecycleFacts(snapshot, matchingClosedMarketHistory(snapshot));
  const facts = fourTabStrategyFacts(snapshot, closedMarketClose, lifecycleFacts);
  const snapshotIds = fourTabStrategySnapshotIds(snapshot);
  const history = priorFactHistory(snapshot);
  const evaluation = evaluateStrategyScript(
    script,
    facts,
    {
      symbol: snapshot.symbol,
      timeframe: snapshot.primaryTimeframe,
      candleCutoff: snapshot.asOfCloseTime,
      snapshotIds,
    },
    history,
  );

  rememberFactFrame(snapshot, {
    timeframe: snapshot.primaryTimeframe,
    candleCutoff: snapshot.asOfCloseTime,
    facts: { ...facts },
    snapshotIds: [...snapshotIds],
  });
  return evaluation;
}

function appTimeframe(value: string): Timeframe | undefined {
  return timeframes.includes(value as Timeframe) ? value as Timeframe : undefined;
}

function binanceApiSymbol(displaySymbol: string): string {
  return displaySymbol.replace(/[^a-z0-9]/giu, "").toUpperCase();
}

/** Exact Binance market series backing the current Four-Tab primary snapshot. */
export function fourTabMarketSeriesKey(snapshot: FourTabAnalysisSnapshot): MarketSeriesKey | undefined {
  const timeframe = appTimeframe(snapshot.primaryTimeframe);
  const apiSymbol = binanceApiSymbol(snapshot.symbol);
  if (!timeframe || !apiSymbol) return undefined;
  return createMarketSeriesKey(apiSymbol, binanceIntervalByTimeframe[timeframe]);
}

/** Exact closed primary history through the Four-Tab cutoff; never includes forming candles. */
export function matchingClosedMarketHistory(snapshot: FourTabAnalysisSnapshot): Candle[] {
  if (!Number.isSafeInteger(snapshot.asOfCloseTime) || snapshot.asOfCloseTime <= 0) {
    return [];
  }

  const key = fourTabMarketSeriesKey(snapshot);
  if (!key) return [];

  const candles = marketDataStore
    .getSnapshot(key)
    .closed
    .filter((item) => item.isClosed === true && item.closeTime <= snapshot.asOfCloseTime)
    .map((item): Candle => ({
      openTime: item.openTime,
      closeTime: item.closeTime,
      open: item.open,
      high: item.high,
      low: item.low,
      close: item.close,
      volume: item.volume,
      closed: true,
    }));

  return candles.length > 0 && candles[candles.length - 1].closeTime === snapshot.asOfCloseTime
    ? candles
    : [];
}

/** Returns only the close from the exact primary candle used by the snapshot. */
export function matchingClosedMarketClose(snapshot: FourTabAnalysisSnapshot): number | undefined {
  const candle = matchingClosedMarketHistory(snapshot).slice(-1)[0];
  return candle && Number.isFinite(candle.close) && candle.close > 0 ? candle.close : undefined;
}
