export interface Candle {
  readonly openTime: number;
  readonly closeTime: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number;
  readonly closed: boolean;
}

export type TimeframeRole = "LOWER_TIMING" | "PRIMARY_THESIS" | "HIGHER_REGIME";

export interface PriceZone {
  readonly low: number;
  readonly high: number;
}

export interface EngineSnapshot<T> {
  readonly engineId: string;
  readonly engineVersion: string;
  readonly snapshotId: string;
  readonly sourceBarCutoffIndex: number;
  readonly sourceBarCutoffTime: number;
  readonly asOfCloseTime: number;
  readonly inputFingerprint: string;
  readonly configFingerprint: string;
  readonly provisional: boolean;
  readonly payload: T | null;
}

export interface AnalysisContext {
  readonly symbol: string;
  readonly timeframe: string;
  readonly timeframeRole: TimeframeRole;
  readonly candles: readonly Candle[];
  readonly asOfCloseTime: number;
  readonly tickSize: number;
}

export function isFiniteCandle(candle: Candle): boolean {
  return [candle.openTime, candle.closeTime, candle.open, candle.high, candle.low, candle.close, candle.volume]
    .every(Number.isFinite)
    && candle.closeTime > candle.openTime
    && candle.high >= Math.max(candle.open, candle.close, candle.low)
    && candle.low <= Math.min(candle.open, candle.close, candle.high)
    && candle.volume >= 0;
}

export function confirmedCandles(candles: readonly Candle[], asOfCloseTime: number): Candle[] {
  const result = candles.filter((candle) => candle.closed && candle.closeTime <= asOfCloseTime);
  for (let index = 0; index < result.length; index += 1) {
    const current = result[index];
    const previous = result[index - 1];
    if (!isFiniteCandle(current) || (previous && previous.openTime >= current.openTime)) {
      throw new Error("Invalid closed candle sequence");
    }
  }
  return result;
}
