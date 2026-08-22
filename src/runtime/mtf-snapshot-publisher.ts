import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { buildSnapshot } from "@/core/fingerprint";
import type { Candle, EngineSnapshot } from "@/core/types";
import { confirmedCandlesFromKlines } from "./confirmed-kline";
import { SnapshotRegistry } from "./snapshot-registry";

export function publishConfirmedCandleSnapshot(
  registry: SnapshotRegistry,
  symbol: string,
  timeframe: string,
  klines: readonly BinanceFuturesKline[],
  asOfTime = Date.now(),
): EngineSnapshot<readonly Candle[]> | null {
  const candles = confirmedCandlesFromKlines(klines, asOfTime);
  const cutoff = candles.at(-1)?.closeTime;
  if (cutoff === undefined) return null;
  const snapshot = buildSnapshot({ engineId: "MTF_CANDLES", engineVersion: "2.1.0", candles, asOfCloseTime: cutoff, config: { timeframe }, payload: candles });
  registry.publish(snapshot, symbol, timeframe);
  return snapshot;
}
