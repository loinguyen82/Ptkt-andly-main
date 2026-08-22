import { buildSnapshot } from "@/core/fingerprint";
import { confirmedCandles, type AnalysisContext, type EngineSnapshot, type PriceZone } from "@/core/types";

export type BreakoutQuality = "NOT_APPLICABLE" | "FORMING" | "LOW" | "MEDIUM" | "HIGH";
export interface BreakoutAssessment { zone: PriceZone; direction: "BULLISH" | "BEARISH"; quality: BreakoutQuality; displacementAtr: number; relativeVolume: number | null; }

export function assessBreakoutQuality(context: AnalysisContext, zone: PriceZone, atr: number, averageVolume?: number): EngineSnapshot<BreakoutAssessment> {
  const candles = confirmedCandles(context.candles, context.asOfCloseTime); const candle = candles.at(-1);
  if (!candle) return buildSnapshot({ engineId: "BREAKOUT_QUALITY", engineVersion: "2.1.0", candles, asOfCloseTime: context.asOfCloseTime, config: { zone, atr, averageVolume }, payload: null });
  const direction = candle.close > zone.high ? "BULLISH" : "BEARISH"; const beyond = direction === "BULLISH" ? candle.close - zone.high : zone.low - candle.close; const displacementAtr = atr > 0 ? beyond / atr : 0; const hasUsableAverageVolume = averageVolume !== undefined && Number.isFinite(averageVolume) && averageVolume > 0; const relativeVolume = hasUsableAverageVolume ? candle.volume / averageVolume : null;
  const outside = beyond > 0; const body = Math.abs(candle.close - candle.open); const quality: BreakoutQuality = !outside ? "NOT_APPLICABLE" : displacementAtr < 0.1 ? "FORMING" : displacementAtr >= 0.5 && body >= (candle.high - candle.low) * 0.5 && relativeVolume !== null && relativeVolume >= 1.2 ? "HIGH" : displacementAtr >= 0.25 ? "MEDIUM" : "LOW";
  return buildSnapshot({ engineId: "BREAKOUT_QUALITY", engineVersion: "2.1.0", candles, asOfCloseTime: context.asOfCloseTime, config: { zone, atr, averageVolume }, payload: { zone, direction, quality, displacementAtr, relativeVolume } });
}
