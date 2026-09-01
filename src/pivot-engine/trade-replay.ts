export type PivotReactionSide = "support" | "resistance";
export type PivotReactionOutcome = "no-touch" | "rejection" | "break" | "unresolved";

export interface PivotTradeSample {
  timeMs: number;
  price: number;
}

export interface PivotTouchCandle {
  timeMs: number;
  high: number;
  low: number;
}

export interface PivotReplayThresholds {
  /** Distance from the mathematical level that still counts as a touch. */
  touchToleranceTicks?: number;
  /** Move back to the approach side required to confirm a rejection. */
  reclaimTicks: number;
  /** Move through the level required to confirm a break. */
  failureTicks: number;
  /** Optional observation horizon after the first touch. */
  observationMs?: number;
}

export interface PivotTradeReplayResult {
  outcome: PivotReactionOutcome;
  side: PivotReactionSide;
  level: number;
  firstTouchIndex: number | null;
  firstTouchTimeMs: number | null;
  firstTouchPrice: number | null;
  maxAdverseTicks: number;
  maxReclaimTicks: number;
  timeToFailureMs: number | null;
  timeToReclaimMs: number | null;
  retestCount: number;
}

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a positive finite number`);
}

function assertNonNegativeFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be a non-negative finite number`);
}

function validateTrades(trades: readonly PivotTradeSample[]): void {
  let previousTime = -Infinity;
  for (const trade of trades) {
    if (!Number.isSafeInteger(trade.timeMs) || trade.timeMs < 0 || !Number.isFinite(trade.price) || trade.price <= 0) {
      throw new Error("Pivot trade replay contains an invalid trade");
    }
    if (trade.timeMs < previousTime) throw new Error("Pivot trade replay must be ordered by time");
    previousTime = trade.timeMs;
  }
}

function isApproachSide(price: number, level: number, tolerance: number, side: PivotReactionSide): boolean {
  return side === "support" ? price > level + tolerance : price < level - tolerance;
}

function isTouchOrBeyond(price: number, level: number, tolerance: number, side: PivotReactionSide): boolean {
  return side === "support" ? price <= level + tolerance : price >= level - tolerance;
}

function adverseTicks(price: number, level: number, tickSize: number, side: PivotReactionSide): number {
  return side === "support"
    ? Math.max(0, (level - price) / tickSize)
    : Math.max(0, (price - level) / tickSize);
}

function reclaimTicks(price: number, level: number, tickSize: number, side: PivotReactionSide): number {
  return side === "support"
    ? Math.max(0, (price - level) / tickSize)
    : Math.max(0, (level - price) / tickSize);
}

/**
 * Coarse 1m screening only. A candle is a candidate when its traded range
 * intersects the level band. Direction/order is deliberately NOT inferred
 * from OHLC; aggregate-trade replay must decide that later.
 */
export function findPivotTouchCandles(
  candles: readonly PivotTouchCandle[],
  level: number,
  tickSize: number,
  touchToleranceTicks = 1,
): PivotTouchCandle[] {
  assertPositiveFinite(level, "Pivot level");
  assertPositiveFinite(tickSize, "Tick size");
  assertNonNegativeFinite(touchToleranceTicks, "Touch tolerance");
  const tolerance = touchToleranceTicks * tickSize;

  return candles.filter((candle) => {
    if (
      !Number.isSafeInteger(candle.timeMs) || candle.timeMs < 0 ||
      !Number.isFinite(candle.high) || !Number.isFinite(candle.low) ||
      candle.high <= 0 || candle.low <= 0 || candle.high < candle.low
    ) throw new Error("Pivot touch scan contains an invalid candle");
    return candle.high >= level - tolerance && candle.low <= level + tolerance;
  });
}

/**
 * Replays Binance-style time-ordered market trades around one pivot level.
 *
 * A rejection is confirmed only when price first approaches from the expected
 * side, touches the level band, then reclaims `reclaimTicks` before penetrating
 * `failureTicks`. A break is the inverse event ordering. This avoids deriving
 * intrabar path from a candle wick.
 */
export function replayPivotLevel(
  trades: readonly PivotTradeSample[],
  level: number,
  side: PivotReactionSide,
  tickSize: number,
  thresholds: PivotReplayThresholds,
): PivotTradeReplayResult {
  assertPositiveFinite(level, "Pivot level");
  assertPositiveFinite(tickSize, "Tick size");
  assertPositiveFinite(thresholds.reclaimTicks, "Reclaim ticks");
  assertPositiveFinite(thresholds.failureTicks, "Failure ticks");
  const touchToleranceTicks = thresholds.touchToleranceTicks ?? 1;
  assertNonNegativeFinite(touchToleranceTicks, "Touch tolerance");
  if (thresholds.observationMs !== undefined) assertPositiveFinite(thresholds.observationMs, "Observation window");
  validateTrades(trades);

  const tolerance = touchToleranceTicks * tickSize;
  let approached = false;
  let firstTouchIndex: number | null = null;

  for (let index = 0; index < trades.length; index += 1) {
    const price = trades[index].price;
    if (isApproachSide(price, level, tolerance, side)) approached = true;
    if (approached && isTouchOrBeyond(price, level, tolerance, side)) {
      firstTouchIndex = index;
      break;
    }
  }

  if (firstTouchIndex === null) {
    return {
      outcome: "no-touch",
      side,
      level,
      firstTouchIndex: null,
      firstTouchTimeMs: null,
      firstTouchPrice: null,
      maxAdverseTicks: 0,
      maxReclaimTicks: 0,
      timeToFailureMs: null,
      timeToReclaimMs: null,
      retestCount: 0,
    };
  }

  const firstTouch = trades[firstTouchIndex];
  const observationEnd = thresholds.observationMs === undefined
    ? Infinity
    : firstTouch.timeMs + thresholds.observationMs;
  let maxAdverse = 0;
  let maxReclaim = 0;
  let failureIndex: number | null = null;
  let reclaimIndex: number | null = null;
  let retestCount = 0;
  let movedAwayAfterTouch = false;

  for (let index = firstTouchIndex; index < trades.length; index += 1) {
    const trade = trades[index];
    if (trade.timeMs > observationEnd) break;

    const adverse = adverseTicks(trade.price, level, tickSize, side);
    const reclaim = reclaimTicks(trade.price, level, tickSize, side);
    maxAdverse = Math.max(maxAdverse, adverse);
    maxReclaim = Math.max(maxReclaim, reclaim);

    if (failureIndex === null && adverse >= thresholds.failureTicks) failureIndex = index;
    if (reclaimIndex === null && reclaim >= thresholds.reclaimTicks) reclaimIndex = index;

    if (reclaim >= thresholds.reclaimTicks) movedAwayAfterTouch = true;
    else if (movedAwayAfterTouch && isTouchOrBeyond(trade.price, level, tolerance, side)) {
      retestCount += 1;
      movedAwayAfterTouch = false;
    }
  }

  let outcome: PivotReactionOutcome = "unresolved";
  if (reclaimIndex !== null && (failureIndex === null || reclaimIndex < failureIndex)) outcome = "rejection";
  else if (failureIndex !== null && (reclaimIndex === null || failureIndex < reclaimIndex)) outcome = "break";

  return {
    outcome,
    side,
    level,
    firstTouchIndex,
    firstTouchTimeMs: firstTouch.timeMs,
    firstTouchPrice: firstTouch.price,
    maxAdverseTicks: maxAdverse,
    maxReclaimTicks: maxReclaim,
    timeToFailureMs: failureIndex === null ? null : trades[failureIndex].timeMs - firstTouch.timeMs,
    timeToReclaimMs: reclaimIndex === null ? null : trades[reclaimIndex].timeMs - firstTouch.timeMs,
    retestCount,
  };
}
