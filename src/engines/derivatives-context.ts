import { buildSnapshot } from "@/core/fingerprint";
import { confirmedCandles, type AnalysisContext, type EngineSnapshot } from "@/core/types";
import type {
  BinanceFuturesFundingRate,
  BinanceFuturesLongShortRatio,
  BinanceFuturesOpenInterestStat,
  BinanceFuturesPremiumIndex,
  BinanceFuturesTakerBuySell,
} from "@/api/binanceFutures";

export type DerivativesPositionState =
  | "LONG_BUILDUP"
  | "SHORT_BUILDUP"
  | "SHORT_COVERING"
  | "LONG_LIQUIDATION_OR_EXIT"
  | "MIXED"
  | "UNAVAILABLE";

export type DerivativesDirectionalAlignment = "BULLISH" | "BEARISH" | "NEUTRAL" | "UNAVAILABLE";

export interface DerivativesContextInput {
  openInterest?: readonly BinanceFuturesOpenInterestStat[];
  taker?: readonly BinanceFuturesTakerBuySell[];
  funding?: readonly BinanceFuturesFundingRate[];
  globalLongShort?: readonly BinanceFuturesLongShortRatio[];
  topTraderAccount?: readonly BinanceFuturesLongShortRatio[];
  topTraderPosition?: readonly BinanceFuturesLongShortRatio[];
  premium?: BinanceFuturesPremiumIndex | null;
}

export interface DerivativesContextPayload {
  state: DerivativesPositionState;
  alignment: DerivativesDirectionalAlignment;
  coverage: {
    available: number;
    expected: number;
    complete: boolean;
  };
  priceReturn: number | null;
  openInterestDelta: number | null;
  openInterestDeltaPct: number | null;
  openInterestDeltaZScore: number | null;
  takerBuySellRatio: number | null;
  takerImbalance: number | null;
  fundingRate: number | null;
  fundingPercentile: number | null;
  globalLongShortRatio: number | null;
  globalLongShortChange: number | null;
  topTraderAccountRatio: number | null;
  topTraderPositionRatio: number | null;
  topTraderPositionDivergence: number | null;
  basisPercent: number | null;
}

function atOrBefore<T>(rows: readonly T[] | undefined, cutoff: number, time: (row: T) => number): T[] {
  return (rows ?? []).filter((row) => {
    const timestamp = time(row);
    return Number.isSafeInteger(timestamp) && timestamp >= 0 && timestamp <= cutoff;
  });
}

function delta(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  return values.at(-1)! - values.at(-2)!;
}

function percentDelta(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const prior = values.at(-2)!;
  if (!Number.isFinite(prior) || prior === 0) return null;
  return (values.at(-1)! - prior) / Math.abs(prior);
}

function zScoreOfLatestDelta(values: readonly number[]): number | null {
  if (values.length < 4) return null;
  const deltas = values.slice(1).map((value, index) => value - values[index]);
  const latest = deltas.at(-1)!;
  const baseline = deltas.slice(0, -1);
  if (baseline.length < 2) return null;
  const mean = baseline.reduce((sum, value) => sum + value, 0) / baseline.length;
  const variance = baseline.reduce((sum, value) => sum + (value - mean) ** 2, 0) / baseline.length;
  const standardDeviation = Math.sqrt(variance);
  return standardDeviation > 0 ? (latest - mean) / standardDeviation : 0;
}

function percentileOfLatest(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const latest = values.at(-1)!;
  const finite = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (finite.length === 0) return null;
  const lessOrEqual = finite.filter((value) => value <= latest).length;
  return lessOrEqual / finite.length;
}

function latestRatio(rows: readonly BinanceFuturesLongShortRatio[]): number | null {
  return rows.length > 0 ? rows.at(-1)!.longShortRatio : null;
}

export function analyzeDerivativesContext(
  context: AnalysisContext,
  input: DerivativesContextInput,
): EngineSnapshot<DerivativesContextPayload> {
  const candles = confirmedCandles(context.candles, context.asOfCloseTime);
  const priceCloses = candles.map((candle) => candle.close);
  const priceReturn = priceCloses.length >= 2 && priceCloses.at(-2)! !== 0
    ? priceCloses.at(-1)! / priceCloses.at(-2)! - 1
    : null;

  const openInterest = atOrBefore(input.openInterest, context.asOfCloseTime, (row) => row.timestamp);
  const taker = atOrBefore(input.taker, context.asOfCloseTime, (row) => row.timestamp);
  const funding = atOrBefore(input.funding, context.asOfCloseTime, (row) => row.fundingTime);
  const globalLongShort = atOrBefore(input.globalLongShort, context.asOfCloseTime, (row) => row.timestamp);
  const topTraderAccount = atOrBefore(input.topTraderAccount, context.asOfCloseTime, (row) => row.timestamp);
  const topTraderPosition = atOrBefore(input.topTraderPosition, context.asOfCloseTime, (row) => row.timestamp);
  const premium = input.premium && input.premium.timestamp <= context.asOfCloseTime ? input.premium : null;

  const oiValues = openInterest.map((row) => row.sumOpenInterest);
  const openInterestDelta = delta(oiValues);
  const openInterestDeltaPct = percentDelta(oiValues);
  const openInterestDeltaZScore = zScoreOfLatestDelta(oiValues);

  const latestTaker = taker.at(-1);
  const takerBuySellRatio = latestTaker?.buySellRatio ?? null;
  const takerTotal = latestTaker ? latestTaker.buyVolume + latestTaker.sellVolume : 0;
  const takerImbalance = latestTaker && takerTotal > 0
    ? (latestTaker.buyVolume - latestTaker.sellVolume) / takerTotal
    : null;

  const fundingRates = funding.map((row) => row.fundingRate);
  const fundingRate = fundingRates.at(-1) ?? null;
  const fundingPercentile = percentileOfLatest(fundingRates);

  const globalRatioValues = globalLongShort.map((row) => row.longShortRatio);
  const globalLongShortRatio = latestRatio(globalLongShort);
  const globalLongShortChange = delta(globalRatioValues);
  const topTraderAccountRatio = latestRatio(topTraderAccount);
  const topTraderPositionRatio = latestRatio(topTraderPosition);
  const topTraderPositionDivergence = topTraderPositionRatio !== null && globalLongShortRatio !== null
    ? topTraderPositionRatio - globalLongShortRatio
    : null;

  const basisPercent = premium && premium.indexPrice > 0
    ? (premium.markPrice - premium.indexPrice) / premium.indexPrice
    : null;

  let state: DerivativesPositionState = "UNAVAILABLE";
  if (priceReturn !== null && openInterestDelta !== null) {
    const priceSign = Math.sign(priceReturn);
    const oiSign = Math.sign(openInterestDelta);
    if (priceSign > 0 && oiSign > 0) state = "LONG_BUILDUP";
    else if (priceSign < 0 && oiSign > 0) state = "SHORT_BUILDUP";
    else if (priceSign > 0 && oiSign < 0) state = "SHORT_COVERING";
    else if (priceSign < 0 && oiSign < 0) state = "LONG_LIQUIDATION_OR_EXIT";
    else state = "MIXED";
  }

  let alignment: DerivativesDirectionalAlignment = state === "UNAVAILABLE" ? "UNAVAILABLE" : "NEUTRAL";
  if ((state === "LONG_BUILDUP" || state === "SHORT_COVERING") && (takerImbalance === null || takerImbalance >= 0)) alignment = "BULLISH";
  if ((state === "SHORT_BUILDUP" || state === "LONG_LIQUIDATION_OR_EXIT") && (takerImbalance === null || takerImbalance <= 0)) alignment = "BEARISH";

  const availability = [
    openInterest.length >= 2,
    taker.length >= 1,
    funding.length >= 1,
    globalLongShort.length >= 1,
    topTraderPosition.length >= 1,
    Boolean(premium),
  ];
  const available = availability.filter(Boolean).length;

  return buildSnapshot({
    engineId: "DERIVATIVES_CONTEXT",
    engineVersion: "1.0.0",
    candles,
    asOfCloseTime: context.asOfCloseTime,
    config: {
      sourceCutoffs: {
        openInterest: openInterest.at(-1)?.timestamp ?? null,
        taker: taker.at(-1)?.timestamp ?? null,
        funding: funding.at(-1)?.fundingTime ?? null,
        globalLongShort: globalLongShort.at(-1)?.timestamp ?? null,
        topTraderAccount: topTraderAccount.at(-1)?.timestamp ?? null,
        topTraderPosition: topTraderPosition.at(-1)?.timestamp ?? null,
        premium: premium?.timestamp ?? null,
      },
    },
    payload: {
      state,
      alignment,
      coverage: { available, expected: availability.length, complete: available === availability.length },
      priceReturn,
      openInterestDelta,
      openInterestDeltaPct,
      openInterestDeltaZScore,
      takerBuySellRatio,
      takerImbalance,
      fundingRate,
      fundingPercentile,
      globalLongShortRatio,
      globalLongShortChange,
      topTraderAccountRatio,
      topTraderPositionRatio,
      topTraderPositionDivergence,
      basisPercent,
    },
  });
}
