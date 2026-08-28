import { useMemo, useRef } from "react";
import { type BinanceFuturesContract, type BinanceFuturesKline } from "@/api/binanceFutures";
import { binanceIntervalByTimeframe, type Timeframe } from "@/data/tradingData";
import { useMarketDataSeriesGroup } from "@/features/market/useMarketDataSeries";
import {
  analyzeTimeframeReactionLevels,
  FEATURED_REACTION_TIMEFRAMES,
  type TimeframeReactionLevels,
} from "./timeframeReactionEngine";

const REACTION_REFRESH_INTERVAL_MS = 60_000;

interface ReactionAnalysisCacheEntry {
  symbol: string;
  tickSize: number;
  candles: readonly BinanceFuturesKline[];
  levels?: TimeframeReactionLevels;
  failed: boolean;
}

function watchedTimeframes(selected: Timeframe): readonly Timeframe[] {
  return FEATURED_REACTION_TIMEFRAMES.includes(selected)
    ? FEATURED_REACTION_TIMEFRAMES
    : [...FEATURED_REACTION_TIMEFRAMES, selected];
}

function sameKlineSeries(
  left: readonly BinanceFuturesKline[],
  right: readonly BinanceFuturesKline[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (
      a.openTime !== b.openTime
      || a.closeTime !== b.closeTime
      || a.open !== b.open
      || a.high !== b.high
      || a.low !== b.low
      || a.close !== b.close
      || a.volume !== b.volume
      || a.isClosed !== b.isClosed
    ) return false;
  }
  return true;
}

export function useTimeframeReactionLevels(
  contract: BinanceFuturesContract,
  selectedTimeframe: Timeframe,
) {
  const watched = useMemo(() => watchedTimeframes(selectedTimeframe), [selectedTimeframe]);
  const requests = useMemo(
    () => watched.map((timeframe) => ({
      apiSymbol: contract.apiSymbol,
      interval: binanceIntervalByTimeframe[timeframe],
      limit: 240,
    })),
    [contract.apiSymbol, watched],
  );
  const series = useMarketDataSeriesGroup(requests, {
    refreshIntervalMs: REACTION_REFRESH_INTERVAL_MS,
    includeRunning: false,
  });
  const analysisCacheRef = useRef(new Map<Timeframe, ReactionAnalysisCacheEntry>());

  return useMemo(() => {
    const levels: Partial<Record<Timeframe, TimeframeReactionLevels>> = {};
    const failedTimeframes: Timeframe[] = [];
    let loading = false;
    const activeTimeframes = new Set(watched);

    for (const cachedTimeframe of analysisCacheRef.current.keys()) {
      if (!activeTimeframes.has(cachedTimeframe)) analysisCacheRef.current.delete(cachedTimeframe);
    }

    watched.forEach((timeframe, index) => {
      const snapshot = series[index];
      if (!snapshot || snapshot.status === "idle" || snapshot.status === "loading") {
        loading = true;
        return;
      }
      if (snapshot.closed.length === 0) {
        failedTimeframes.push(timeframe);
        return;
      }

      const cached = analysisCacheRef.current.get(timeframe);
      if (
        cached
        && cached.symbol === contract.displaySymbol
        && cached.tickSize === contract.tickSize
        && sameKlineSeries(cached.candles, snapshot.closed)
      ) {
        if (cached.failed) failedTimeframes.push(timeframe);
        else if (cached.levels) levels[timeframe] = cached.levels;
        return;
      }

      try {
        const nextLevels = analyzeTimeframeReactionLevels({
          symbol: contract.displaySymbol,
          timeframe,
          candles: snapshot.closed,
          tickSize: contract.tickSize,
        });
        analysisCacheRef.current.set(timeframe, {
          symbol: contract.displaySymbol,
          tickSize: contract.tickSize,
          candles: snapshot.closed,
          levels: nextLevels,
          failed: false,
        });
        levels[timeframe] = nextLevels;
      } catch {
        analysisCacheRef.current.set(timeframe, {
          symbol: contract.displaySymbol,
          tickSize: contract.tickSize,
          candles: snapshot.closed,
          failed: true,
        });
        failedTimeframes.push(timeframe);
      }
    });
    return {
      timeframeReactionLevels: levels,
      timeframeReactionLoading: loading,
      timeframeReactionFailed: failedTimeframes,
    };
  }, [contract.displaySymbol, contract.tickSize, series, watched]);
}
