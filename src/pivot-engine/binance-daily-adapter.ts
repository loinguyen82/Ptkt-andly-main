import type { BinanceFuturesContract, BinanceFuturesKline } from "@/api/binanceFutures";
import type { AssetClass, DailyBar } from "./types";

export const BINANCE_DAILY_PERIOD_MS = 86_400_000;

/**
 * Binance Futures Daily klines align openTime to the UTC day boundary, so a
 * timestamp's period id is just that boundary. This is Binance-specific
 * knowledge (spec §3.3) and stays confined to this adapter — the calculator
 * and period-resolver never hardcode a rollover rule.
 */
export function getBinanceDailyPeriodId(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) throw new Error("Binance Daily timestamp must be finite");
  return String(Math.floor(timestampMs / BINANCE_DAILY_PERIOD_MS) * BINANCE_DAILY_PERIOD_MS);
}

/** Returns the next UTC Binance Daily boundary strictly after timestampMs. */
export function getNextBinanceDailyRollover(timestampMs: number): number {
  if (!Number.isFinite(timestampMs)) throw new Error("Binance Daily timestamp must be finite");
  return (Math.floor(timestampMs / BINANCE_DAILY_PERIOD_MS) + 1) * BINANCE_DAILY_PERIOD_MS;
}

function assetClassFor(contract: BinanceFuturesContract): AssetClass {
  return contract.contractType === "TRADIFI_PERPETUAL" ? "forex" : "crypto";
}

/**
 * Maps provider Daily klines (fetched with interval "1d") into DailyBar
 * records. Never derives these from intraday candles — spec §3.2.
 */
export function dailyBarsFromFuturesKlines(
  contract: BinanceFuturesContract,
  klines: readonly BinanceFuturesKline[],
  now = Date.now(),
): DailyBar[] {
  const assetClass = assetClassFor(contract);

  return klines.map((kline) => ({
    symbol: contract.apiSymbol,
    venue: "BINANCE",
    assetClass,

    resolution: "D",

    periodId: getBinanceDailyPeriodId(kline.openTime),
    startTimeMs: kline.openTime,
    endTimeMs: kline.closeTime,

    open: kline.open,
    high: kline.high,
    low: kline.low,
    close: kline.close,
    volume: kline.volume,

    // Provider closure provenance is authoritative but remains bounded by the
    // supplied analysis cutoff. Keeping the fallback only for legacy fixtures
    // without `isClosed` avoids promoting a real forming candle when a browser
    // clock is fast; the production REST parser attaches `isClosed` after its
    // close-safety margin.
    isComplete: kline.isClosed === true
      ? kline.closeTime <= now
      : kline.isClosed === undefined && kline.closeTime <= now,

    sessionMode: "native",
    timezone: "UTC",

    closeSemantics: "last-trade",
  }));
}
