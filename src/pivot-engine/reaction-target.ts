import type { PivotReactionSide, PivotTouchCandle } from "./trade-replay";

export interface PivotReactionTargetResult {
  success: boolean;
  side: PivotReactionSide;
  level: number;
  minimumMovePrice: number;
  targetPrice: number;
  maxReactionPrice: number;
  maxAdversePrice: number;
  confirmedAtTimeMs: number | null;
  timeToTargetMs: number | null;
  evaluatedCandleCount: number;
}

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a positive finite number`);
}

function validateCandles(candles: readonly PivotTouchCandle[]): void {
  let previousTime = -Infinity;
  for (const candle of candles) {
    if (
      !Number.isSafeInteger(candle.timeMs) || candle.timeMs < 0 ||
      !Number.isFinite(candle.high) || !Number.isFinite(candle.low) ||
      candle.high <= 0 || candle.low <= 0 || candle.high < candle.low
    ) throw new Error("Pivot reaction target scan contains an invalid candle");
    if (candle.timeMs <= previousTime) {
      throw new Error("Pivot reaction target candles must be strictly ordered by time");
    }
    previousTime = candle.timeMs;
  }
}

/**
 * Product success thresholds expressed in raw traded price units, not ticks or
 * probabilities. A larger move still counts as success.
 */
export function getDefaultPivotReactionTargetPrice(symbol: string): number {
  switch (symbol.toUpperCase()) {
    case "BTCUSDT":
      return 500;
    case "XAUUSDT":
      return 5;
    default:
      throw new Error(`No default pivot reaction target for ${symbol}`);
  }
}

/**
 * Deterministically checks whether price produced one sufficient reaction leg
 * after an exact touch. The candle containing the touch is always excluded so
 * its unknown intrabar OHLC order cannot manufacture a successful reaction.
 *
 * `candles` must be closed candles. The caller controls the finite observation
 * window by the candles supplied to this function.
 */
export function evaluatePivotReactionTargetFromClosedCandles(
  candles: readonly PivotTouchCandle[],
  level: number,
  side: PivotReactionSide,
  firstTouchTimeMs: number,
  minimumMovePrice: number,
  candleIntervalMs = 60_000,
): PivotReactionTargetResult {
  assertPositiveFinite(level, "Pivot level");
  assertPositiveFinite(minimumMovePrice, "Minimum reaction move");
  assertPositiveFinite(candleIntervalMs, "Candle interval");
  if (!Number.isSafeInteger(firstTouchTimeMs) || firstTouchTimeMs < 0) {
    throw new Error("First touch time must be a non-negative safe integer");
  }
  if (!Number.isSafeInteger(candleIntervalMs)) {
    throw new Error("Candle interval must be a safe integer");
  }
  if (side === "resistance" && minimumMovePrice >= level) {
    throw new Error("Resistance reaction target must remain above zero");
  }
  validateCandles(candles);

  const touchCandleOpen = Math.floor(firstTouchTimeMs / candleIntervalMs) * candleIntervalMs;
  const firstEligibleOpen = touchCandleOpen + candleIntervalMs;
  const targetPrice = side === "support" ? level + minimumMovePrice : level - minimumMovePrice;

  let maxReactionPrice = 0;
  let maxAdversePrice = 0;
  let confirmedAtTimeMs: number | null = null;
  let evaluatedCandleCount = 0;

  for (const candle of candles) {
    if (candle.timeMs < firstEligibleOpen) continue;
    evaluatedCandleCount += 1;

    const reaction = side === "support"
      ? Math.max(0, candle.high - level)
      : Math.max(0, level - candle.low);
    const adverse = side === "support"
      ? Math.max(0, level - candle.low)
      : Math.max(0, candle.high - level);

    maxReactionPrice = Math.max(maxReactionPrice, reaction);
    maxAdversePrice = Math.max(maxAdversePrice, adverse);

    if (confirmedAtTimeMs === null && reaction >= minimumMovePrice) {
      // The data contract is closed-candle only, so confirmation is conservative
      // at the candle close rather than pretending to know the intrabar target time.
      confirmedAtTimeMs = candle.timeMs + candleIntervalMs;
    }
  }

  return {
    success: confirmedAtTimeMs !== null,
    side,
    level,
    minimumMovePrice,
    targetPrice,
    maxReactionPrice,
    maxAdversePrice,
    confirmedAtTimeMs,
    timeToTargetMs: confirmedAtTimeMs === null ? null : confirmedAtTimeMs - firstTouchTimeMs,
    evaluatedCandleCount,
  };
}
