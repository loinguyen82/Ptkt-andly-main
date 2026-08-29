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
} from "@/features/market/market-data-store";
import { fourTabBoundaryLifecycleFacts } from "./fourTabBoundaryLifecycle";
import {
  fourTabStrategyFacts,
  fourTabStrategySnapshotIds,
  strategyScriptCompatibleWithFourTabFacts,
} from "./fourTabStrategyFacts";
import {
  evaluateStrategyScript,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "./strategyScript";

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
  return evaluateStrategyScript(
    script,
    fourTabStrategyFacts(snapshot, closedMarketClose, lifecycleFacts),
    {
      symbol: snapshot.symbol,
      timeframe: snapshot.primaryTimeframe,
      candleCutoff: snapshot.asOfCloseTime,
      snapshotIds: fourTabStrategySnapshotIds(snapshot),
    },
  );
}

function appTimeframe(value: string): Timeframe | undefined {
  return timeframes.includes(value as Timeframe) ? value as Timeframe : undefined;
}

function binanceApiSymbol(displaySymbol: string): string {
  return displaySymbol.replace(/[^a-z0-9]/giu, "").toUpperCase();
}

/** Exact closed primary history through the Four-Tab cutoff; never includes forming candles. */
export function matchingClosedMarketHistory(snapshot: FourTabAnalysisSnapshot): Candle[] {
  const timeframe = appTimeframe(snapshot.primaryTimeframe);
  const apiSymbol = binanceApiSymbol(snapshot.symbol);
  if (!timeframe || !apiSymbol || !Number.isSafeInteger(snapshot.asOfCloseTime) || snapshot.asOfCloseTime <= 0) {
    return [];
  }

  const key = createMarketSeriesKey(apiSymbol, binanceIntervalByTimeframe[timeframe]);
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

/**
 * Returns only the close from the exact primary candle used by the current
 * Four-Tab snapshot. A live/forming price or a nearby closed candle is never
 * substituted, because that would break parity with historical replay.
 */
export function matchingClosedMarketClose(snapshot: FourTabAnalysisSnapshot): number | undefined {
  const candle = matchingClosedMarketHistory(snapshot).slice(-1)[0];
  return candle && Number.isFinite(candle.close) && candle.close > 0 ? candle.close : undefined;
}
