export interface BacktestOutcome { readonly targetTouched: boolean; readonly targetClosedBeyond: boolean; readonly invalidated: boolean; readonly barsToOutcome?: number; }
export function evaluateOutcome({ entryIndex, target, invalidation, candles, maxBars = 100 }: { entryIndex: number; target: number; invalidation: number; candles: readonly { high: number; low: number; close: number }[]; maxBars?: number }): BacktestOutcome {
  if (!Number.isInteger(entryIndex) || entryIndex < 0 || entryIndex >= candles.length) throw new Error("entryIndex is out of range");
  if (!Number.isFinite(target) || !Number.isFinite(invalidation) || target === invalidation) throw new Error("Target and invalidation must be distinct finite prices");
  if (!Number.isInteger(maxBars) || maxBars <= 0) throw new Error("maxBars must be a positive integer");
  for (let offset = 1; offset <= maxBars && entryIndex + offset < candles.length; offset += 1) {
    const candle = candles[entryIndex + offset]!;
    if (![candle.high, candle.low, candle.close].every(Number.isFinite) || candle.high < candle.low) throw new Error(`Invalid outcome candle at index ${entryIndex + offset}`);
    const touched = target >= candle.low && target <= candle.high;
    const beyond = target > invalidation ? candle.close >= target : candle.close <= target;
    const failed = target > invalidation ? candle.close <= invalidation : candle.close >= invalidation;
    if (failed) return { targetTouched: false, targetClosedBeyond: false, invalidated: true, barsToOutcome: offset };
    if (touched || beyond) return { targetTouched: touched, targetClosedBeyond: beyond, invalidated: false, barsToOutcome: offset };
  }
  return { targetTouched: false, targetClosedBeyond: false, invalidated: false };
}
