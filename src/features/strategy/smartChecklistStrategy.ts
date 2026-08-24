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
import {
  FOUR_TAB_STRATEGY_FACTS,
  fourTabStrategyFacts,
  fourTabStrategySnapshotIds,
} from "./fourTabStrategyFacts";
import {
  evaluateStrategyScript,
  type StrategyScript,
  type StrategyScriptEvaluation,
} from "./strategyScript";

const FOUR_TAB_FACT_NAMES = new Set<string>(Object.values(FOUR_TAB_STRATEGY_FACTS));

export function strategyScriptCompatibleWithFourTabFacts(script: StrategyScript): boolean {
  return script.conditions.length > 0
    && script.conditions.every((condition) => FOUR_TAB_FACT_NAMES.has(condition.fact));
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

  return evaluateStrategyScript(
    script,
    fourTabStrategyFacts(snapshot, closedMarketClose),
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

/**
 * Returns only the close from the exact primary candle used by the current
 * Four-Tab snapshot. A live/forming price or a nearby closed candle is never
 * substituted, because that would break parity with historical replay.
 */
export function matchingClosedMarketClose(snapshot: FourTabAnalysisSnapshot): number | undefined {
  const timeframe = appTimeframe(snapshot.primaryTimeframe);
  const apiSymbol = binanceApiSymbol(snapshot.symbol);
  if (!timeframe || !apiSymbol || !Number.isSafeInteger(snapshot.asOfCloseTime) || snapshot.asOfCloseTime <= 0) {
    return undefined;
  }

  const key = createMarketSeriesKey(apiSymbol, binanceIntervalByTimeframe[timeframe]);
  const candle = marketDataStore
    .getSnapshot(key)
    .closed
    .find((item) => item.isClosed === true && item.closeTime === snapshot.asOfCloseTime);

  return candle && Number.isFinite(candle.close) && candle.close > 0 ? candle.close : undefined;
}
