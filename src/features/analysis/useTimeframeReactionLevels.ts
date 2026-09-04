import { useMemo } from "react";
import type { AutomatedAnalysisType } from "@/analysis-settings/automated-analysis-type";
import { type BinanceFuturesContract } from "@/api/binanceFutures";
import { binanceIntervalByTimeframe, type Timeframe } from "@/data/tradingData";
import { useMarketDataSeriesGroup } from "@/features/market/useMarketDataSeries";
import type { EngineInput } from "@/spidertrend-auto-trendline";
import {
  analyzeTimeframeReactionLevels,
  FEATURED_REACTION_TIMEFRAMES,
  type TimeframeReactionLevels,
} from "./timeframeReactionEngine";

const REACTION_REFRESH_INTERVAL_MS = 60_000;

type TrendlineDrawingInput = NonNullable<EngineInput["drawingInput"]>;

function watchedTimeframes(selected: Timeframe): readonly Timeframe[] {
  return FEATURED_REACTION_TIMEFRAMES.includes(selected)
    ? FEATURED_REACTION_TIMEFRAMES
    : [...FEATURED_REACTION_TIMEFRAMES, selected];
}

export function useTimeframeReactionLevels(
  contract: BinanceFuturesContract,
  selectedTimeframe: Timeframe,
  analysisType: AutomatedAnalysisType,
  drawingInput: TrendlineDrawingInput,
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
    // Freshness requests keep running every minute, but a metadata-only
    // refresh must not make the dashboard or reaction engine render again.
    revisionMode: "closed-data",
  });

  return useMemo(() => {
    const levels: Partial<Record<Timeframe, TimeframeReactionLevels>> = {};
    const failedTimeframes: Timeframe[] = [];
    let loading = false;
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
      try {
        levels[timeframe] = analyzeTimeframeReactionLevels({
          symbol: contract.displaySymbol,
          timeframe,
          candles: snapshot.closed,
          tickSize: contract.tickSize,
          analysisType,
          drawingInput,
        });
      } catch {
        failedTimeframes.push(timeframe);
      }
    });
    return {
      timeframeReactionLevels: levels,
      timeframeReactionLoading: loading,
      timeframeReactionFailed: failedTimeframes,
    };
  }, [analysisType, contract.displaySymbol, contract.tickSize, drawingInput, series, watched]);
}
