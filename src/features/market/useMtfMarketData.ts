import { useMemo, useRef } from "react";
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

function successfulReadIsFresh(successfulAt: number | undefined, now: number): boolean {
  return successfulAt !== undefined
    && Number.isFinite(successfulAt)
    && now - successfulAt <= MTF_MARKET_MAX_AGE_MS;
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
  return data.status === "ready"
    && successfulReadIsFresh(data.lastSuccessfulAt[timeframe], now);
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

function useStableClosedKlines(klines: readonly BinanceFuturesKline[]): readonly BinanceFuturesKline[] {
  const next = useMemo(() => closedKlines(klines), [klines]);
  const stableRef = useRef(next);
  if (!sameKlineSeries(stableRef.current, next)) stableRef.current = next;
  return stableRef.current;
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
  const lowerClosed = useStableClosedKlines(lowerSeries.closed);
  const primaryClosed = useStableClosedKlines(primarySeries.closed);
  const higherClosed = useStableClosedKlines(higherSeries.closed);
  const lowerStatus = lowerSeries.status;
  const primaryStatus = primarySeries.status;
  const higherStatus = higherSeries.status;
  const lowerLastSuccessfulAt = lowerSeries.lastSuccessfulAt;
  const primaryLastSuccessfulAt = primarySeries.lastSuccessfulAt;
  const higherLastSuccessfulAt = higherSeries.lastSuccessfulAt;
  // Refresh-start metadata is presentation/transport noise for analysis, but a
  // terminal refresh failure is semantic because it can push retained MTF data
  // past the freshness budget. Keep only that failure event as a memo trigger.
  const lowerFailureAt = lowerSeries.error?.at;
  const primaryFailureAt = primarySeries.error?.at;
  const higherFailureAt = higherSeries.error?.at;

  return useMemo(() => {
    const now = Date.now();
    const entries = [
      { role: "lower" as const, timeframe: lower, status: lowerStatus, lastSuccessfulAt: lowerLastSuccessfulAt, closed: lowerClosed },
      { role: "primary" as const, timeframe: primary, status: primaryStatus, lastSuccessfulAt: primaryLastSuccessfulAt, closed: primaryClosed },
      { role: "higher" as const, timeframe: higher, status: higherStatus, lastSuccessfulAt: higherLastSuccessfulAt, closed: higherClosed },
    ];
    const next: MtfMarketData = {
      identity,
      status: entries.every(({ status }) => status === "ready" || status === "error") ? "ready" : "loading",
      lower: [],
      primary: [],
      higher: [],
      missing: [],
      lastSuccessfulAt: {},
    };
    const missing = next.missing as Timeframe[];
    for (const { role, timeframe, lastSuccessfulAt, closed } of entries) {
      if (lastSuccessfulAt !== undefined) next.lastSuccessfulAt[timeframe] = lastSuccessfulAt;
      next[role] = successfulReadIsFresh(lastSuccessfulAt, now) ? closed : [];
      if (!next[role].length && !missing.includes(timeframe)) missing.push(timeframe);
    }
    return next;
  }, [
    higher,
    higherClosed,
    higherFailureAt,
    higherLastSuccessfulAt,
    higherStatus,
    identity,
    lower,
    lowerClosed,
    lowerFailureAt,
    lowerLastSuccessfulAt,
    lowerStatus,
    primary,
    primaryClosed,
    primaryFailureAt,
    primaryLastSuccessfulAt,
    primaryStatus,
  ]);
}
