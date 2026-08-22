import type { BinanceFuturesKline } from "@/api/binanceFutures";
import { analyzeStructure, type StructureSnapshot } from "@/engines/structure-hierarchy";
import type { EngineSnapshot } from "@/core/types";
import { confirmedCandlesFromKlines } from "./confirmed-kline";
import { SnapshotRegistry } from "./snapshot-registry";

export function publishConfirmedStructureSnapshot(registry: SnapshotRegistry, symbol: string, timeframe: string, klines: readonly BinanceFuturesKline[], tickSize: number, asOfTime = Date.now()): EngineSnapshot<StructureSnapshot> | null {
  if (!Number.isFinite(tickSize) || tickSize <= 0) throw new Error("Invalid structure tick size");
  const candles = confirmedCandlesFromKlines(klines, asOfTime);
  const asOfCloseTime = candles.at(-1)?.closeTime;
  if (asOfCloseTime === undefined) return null;
  const snapshot = analyzeStructure({ symbol, timeframe, timeframeRole: "PRIMARY_THESIS", candles, asOfCloseTime, tickSize });
  registry.publish(snapshot, symbol, timeframe);
  return snapshot;
}
