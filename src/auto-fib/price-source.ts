import type { Candle, PriceInput } from "./types";

export function upperSource(candle: Candle, input: PriceInput) { return input === "wick" ? candle.high : Math.max(candle.open, candle.close); }
export function lowerSource(candle: Candle, input: PriceInput) { return input === "wick" ? candle.low : Math.min(candle.open, candle.close); }
