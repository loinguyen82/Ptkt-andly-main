import { confirmedCandles, type Candle } from "@/core/types";

export type Outcome = "TARGET_X" | "INVALIDATED" | "EXPIRED" | "AMBIGUOUS_INTRABAR_ORDER";
export interface ReplayFrame { closeTime: number; candles: readonly Candle[]; }
export interface ScenarioOutcome { outcome: Outcome; firstOutcomeTime?: number; barsToOutcome?: number; mfe?: number; mae?: number; ambiguousIntrabarOrder: boolean; }
export function replayClosedCandles(candles: readonly Candle[]): readonly ReplayFrame[] { const frames: ReplayFrame[] = []; const confirmed = confirmedCandles(candles, Number.MAX_SAFE_INTEGER); for (let index = 0; index < confirmed.length; index += 1) frames.push({ closeTime: confirmed[index].closeTime, candles: confirmed.slice(0, index + 1) }); return frames; }
export function labelOutcome(candles: readonly Candle[], target: number, invalidation: number, bullish: boolean, entryPrice?: number): ScenarioOutcome {
  if (!Number.isFinite(target) || !Number.isFinite(invalidation) || (entryPrice !== undefined && !Number.isFinite(entryPrice))) throw new Error("Invalid replay price boundary");
  const confirmed = confirmedCandles(candles, Number.MAX_SAFE_INTEGER);
  let mfe = 0; let mae = 0;
  const entry = entryPrice ?? confirmed[0]?.close ?? 0;
  if ((entryPrice !== undefined || confirmed.length > 0) && (bullish ? target <= entry || invalidation >= entry : target >= entry || invalidation <= entry)) throw new Error("Replay target/invalidation geometry is invalid");
  for (let index = 0; index < confirmed.length; index += 1) { const candle = confirmed[index]; mfe = Math.max(mfe, bullish ? candle.high - entry : entry - candle.low); mae = Math.min(mae, bullish ? candle.low - entry : entry - candle.high); const targetHit = bullish ? candle.high >= target : candle.low <= target; const invalidated = bullish ? candle.low <= invalidation : candle.high >= invalidation; if (targetHit && invalidated) return { outcome: "AMBIGUOUS_INTRABAR_ORDER", firstOutcomeTime: candle.closeTime, barsToOutcome: index + 1, mfe, mae, ambiguousIntrabarOrder: true }; if (targetHit) return { outcome: "TARGET_X", firstOutcomeTime: candle.closeTime, barsToOutcome: index + 1, mfe, mae, ambiguousIntrabarOrder: false }; if (invalidated) return { outcome: "INVALIDATED", firstOutcomeTime: candle.closeTime, barsToOutcome: index + 1, mfe, mae, ambiguousIntrabarOrder: false }; }
  return { outcome: "EXPIRED", mfe, mae, ambiguousIntrabarOrder: false };
}
