import type { Candle, ChartType, DrawingInput } from "./types.js";

export interface ResolvedBarValues {
  upper: number;
  lower: number;
}

export function resolveBarValues(
  candle: Candle,
  chartType: ChartType,
  drawingInput: DrawingInput,
): ResolvedBarValues {
  if (drawingInput === "WICK") {
    return { upper: candle.high, lower: candle.low };
  }

  if (chartType === "CANDLE") {
    return {
      upper: Math.max(candle.open, candle.close),
      lower: Math.min(candle.open, candle.close),
    };
  }

  if (candle.leftVwap === undefined || candle.rightVwap === undefined) {
    throw new Error("Raindrop BODY input requires leftVwap and rightVwap");
  }
  return {
    upper: Math.max(candle.leftVwap, candle.rightVwap),
    lower: Math.min(candle.leftVwap, candle.rightVwap),
  };
}
