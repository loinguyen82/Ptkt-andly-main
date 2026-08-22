import type {
  Bias,
  Candle,
  IchimokuSeries,
  InvalidationLevel,
} from "../types.js";

function pushIfDefined(
  output: InvalidationLevel[],
  type: InvalidationLevel["type"],
  price: number | undefined,
  label: string,
  source: string,
  direction: Bias,
): void {
  if (price === undefined || !Number.isFinite(price)) return;
  output.push({ type, price, label, source, direction });
}

export function buildInvalidationLevels(
  candles: Candle[],
  ichimoku: IchimokuSeries,
  bias: Bias,
  swingLookback = 10,
): InvalidationLevel[] {
  const index = candles.length - 1;
  if (index < 0 || bias === "NEUTRAL") return [];
  if (!Number.isInteger(swingLookback) || swingLookback <= 0) {
    throw new Error("swingLookback must be a positive integer");
  }
  const result: InvalidationLevel[] = [];
  const tenkan = ichimoku.tenkanRaw[index];
  const kijun = ichimoku.kijunRaw[index];
  const upper = ichimoku.currentCloudUpper[index];
  const lower = ichimoku.currentCloudLower[index];
  const window = candles.slice(Math.max(0, candles.length - swingLookback));

  if (bias === "BULLISH") {
    const swingLow = Math.min(...window.map(c => c.low));
    pushIfDefined(result, "SOFT", tenkan, "Đóng dưới Tenkan", "TENKAN", "BEARISH");
    pushIfDefined(result, "STRUCTURAL", kijun, "Đóng dưới Kijun", "KIJUN", "BEARISH");
    const full = lower === undefined ? swingLow : Math.min(lower, swingLow);
    pushIfDefined(result, "FULL", full, "Phá đáy Kumo và swing low", "KUMO_SWING", "BEARISH");
  } else {
    const swingHigh = Math.max(...window.map(c => c.high));
    pushIfDefined(result, "SOFT", tenkan, "Đóng trên Tenkan", "TENKAN", "BULLISH");
    pushIfDefined(result, "STRUCTURAL", kijun, "Đóng trên Kijun", "KIJUN", "BULLISH");
    const full = upper === undefined ? swingHigh : Math.max(upper, swingHigh);
    pushIfDefined(result, "FULL", full, "Phá đỉnh Kumo và swing high", "KUMO_SWING", "BULLISH");
  }

  const currentPrice = candles[index]!.close;
  return result.filter(level => bias === "BULLISH" ? level.price < currentPrice : level.price > currentPrice);
}
