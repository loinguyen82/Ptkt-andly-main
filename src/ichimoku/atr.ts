export interface AtrInput { readonly high: number; readonly low: number; readonly close: number; }
export function calculateAtr(candles: readonly AtrInput[], length = 14): (number | undefined)[] {
  if (!Number.isInteger(length) || length <= 0) throw new Error("ATR length must be a positive integer");
  const trueRanges = candles.map((candle, index) => {
    if (![candle.high, candle.low, candle.close].every(Number.isFinite) || candle.high < candle.low) {
      throw new Error(`Invalid ATR candle at index ${index}`);
    }
    const previousClose = candles[index - 1]?.close ?? candle.close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  });
  const output: (number | undefined)[] = new Array(candles.length).fill(undefined);
  let sum = 0;
  for (let index = 0; index < trueRanges.length; index += 1) {
    sum += trueRanges[index]!;
    if (index >= length) sum -= trueRanges[index - length]!;
    if (index >= length - 1) output[index] = sum / length;
  }
  return output;
}
