import { useMemo } from "react";
import { type BinanceFuturesContract, type BinanceFuturesKline } from "@/api/binanceFutures";
import { binanceIntervalByTimeframe, type Timeframe } from "@/data/tradingData";
import { useMarketDataSeriesGroup } from "./useMarketDataSeries";

export interface MtfMarketIdentity extends MtfTimeframes {
  apiSymbol: string;
  key: string;
}
export interface MtfMarketData {
  identity: MtfMarketIdentity;
  status: "loading" | "ready";
  lower: readonly BinanceFuturesKline[];
  primary: readonly BinanceFuturesKline[];
  higher: readonly BinanceFuturesKline[];
  missing: readonly Timeframe[];
  /** Last successful exchange read per timeframe, for stale-context gating. */
  lastSuccessfulAt: Partial<Record<Timeframe, number>>;
}
export interface MtfTimeframes { lower: Timeframe; primary: Timeframe; higher: Timeframe; }
const MTF_REFRESH_INTERVAL_MS = 60_000;
export const MTF_MARKET_MAX_AGE_MS = MTF_REFRESH_INTERVAL_MS * 2 + 10_000;

export function createMtfMarketIdentity(apiSymbol: string, timeframes: MtfTimeframes): MtfMarketIdentity {
  const normalizedSymbol = apiSymbol.trim().toUpperCase();
  return {
    apiSymbol: normalizedSymbol,
    lower: timeframes.lower,
    primary: timeframes.primary,
    higher: timeframes.higher,
    key: `${normalizedSymbol}:${timeframes.lower}:${timeframes.primary}:${timeframes.higher}`,
  };
}

export function isMtfMarketDataReadyFor(
  data: MtfMarketData,
  apiSymbol: string,
  timeframes: MtfTimeframes,
): boolean {
  return data.status === "ready"
    && data.identity.key === createMtfMarketIdentity(apiSymbol, timeframes).key;
}

export function isMtfTimeframeFresh(
  data: MtfMarketData,
  timeframe: Timeframe,
  now = Date.now(),
): boolean {
  const successfulAt = data.lastSuccessfulAt[timeframe];
  return data.status === "ready"
    && successfulAt !== undefined
    && Number.isFinite(successfulAt)
    && now - successfulAt <= MTF_MARKET_MAX_AGE_MS;
}

export function closedKlines(
  klines: readonly BinanceFuturesKline[],
  asOfTime?: number,
): readonly BinanceFuturesKline[] {
  // Parsing owns closure provenance. `asOfTime` is only a historical cutoff
  // between timeframes; it must never promote a non-final exchange candle.
  if (asOfTime !== undefined && !Number.isFinite(asOfTime)) return [];
  return klines.filter(
    (candle) => candle.isClosed === true
      && (asOfTime === undefined || candle.closeTime <= asOfTime),
  );
}
export function useMtfMarketData(contract: BinanceFuturesContract, timeframes: MtfTimeframes) {
  const { lower, primary, higher } = timeframes;
  const identity = useMemo(
    () => createMtfMarketIdentity(contract.apiSymbol, { lower, primary, higher }),
    [contract.apiSymbol, higher, lower, primary],
  );
  const requests = useMemo(
    () => [lower, primary, higher].map((timeframe) => ({
      apiSymbol: identity.apiSymbol,
      interval: binanceIntervalByTimeframe[timeframe],
      limit: 500,
    })),
    [higher, identity.apiSymbol, lower, primary],
  );
  const series = useMarketDataSeriesGroup(
    requests,
    { refreshIntervalMs: MTF_REFRESH_INTERVAL_MS, includeRunning: false },
  );
  const lowerSeries = series[0];
  const primarySeries = series[1];
  const higherSeries = series[2];

  return useMemo(() => {
    const entries = [
      { role: "lower" as const, timeframe: lower, series: lowerSeries },
      { role: "primary" as const, timeframe: primary, series: primarySeries },
      { role: "higher" as const, timeframe: higher, series: higherSeries },
    ];
    const next: MtfMarketData = {
      identity,
      status: entries.every(({ series }) => series.status === "ready" || series.status === "error") ? "ready" : "loading",
      lower: closedKlines(lowerSeries.closed),
      primary: closedKlines(primarySeries.closed),
      higher: closedKlines(higherSeries.closed),
      missing: [],
      lastSuccessfulAt: {},
    };
    const missing = next.missing as Timeframe[];
    for (const { role, timeframe, series } of entries) {
      if (series.lastSuccessfulAt !== undefined) next.lastSuccessfulAt[timeframe] = series.lastSuccessfulAt;
      if (!next[role].length && !missing.includes(timeframe)) missing.push(timeframe);
    }
    return next;
  }, [higher, higherSeries, identity, lower, lowerSeries, primary, primarySeries]);
}
