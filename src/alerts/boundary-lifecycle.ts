import { isFiniteCandle, type Candle, type PriceZone } from "@/core/types";

export type BoundaryRole = "SUPPORT" | "RESISTANCE";

export type BoundaryLifecycleState =
  | "CREATED"
  | "APPROACHING"
  | "TOUCHED"
  | "REJECTED"
  | "BROKEN"
  | "INVALIDATED";

export interface BoundaryDefinition {
  readonly id: string;
  readonly zone: PriceZone;
  readonly role: BoundaryRole;
}

export interface BoundaryLifecyclePolicy {
  /** Distance from the zone that starts the APPROACHING state. */
  readonly approachBps: number;
  /** Favorable close distance required to confirm a rejection after a touch. */
  readonly rejectionBps: number;
  /** Close distance through the zone required to mark it BROKEN. */
  readonly breakBps: number;
  /** Hard close distance through the zone that invalidates immediately. */
  readonly invalidationBps: number;
  /** Consecutive broken closes required to turn BROKEN into INVALIDATED. */
  readonly breakConfirmations: number;
}

export const DEFAULT_BOUNDARY_LIFECYCLE_POLICY: BoundaryLifecyclePolicy = {
  approachBps: 12,
  rejectionBps: 4,
  breakBps: 3,
  invalidationBps: 18,
  breakConfirmations: 2,
};

export type BoundaryLifecycleReason =
  | "NEW_BOUNDARY"
  | "PRICE_APPROACHING"
  | "PRICE_TOUCHED"
  | "REJECTION_CONFIRMED"
  | "BREAK_CONFIRMED"
  | "BREAK_PERSISTED"
  | "HARD_INVALIDATION";

export interface BoundaryLifecycleEvaluation {
  readonly boundaryId: string;
  readonly state: BoundaryLifecycleState;
  readonly previousState?: BoundaryLifecycleState;
  readonly reason: BoundaryLifecycleReason;
  readonly candleCloseTime: number;
  readonly transition: boolean;
  readonly distanceToZoneBps: number;
  readonly touchedThisCandle: boolean;
  readonly touchCount: number;
  readonly breakStreak: number;
  readonly lastTouchedAt?: number;
}

function validateZone(zone: PriceZone): void {
  if (!Number.isFinite(zone.low) || !Number.isFinite(zone.high) || zone.low <= 0 || zone.low > zone.high) {
    throw new Error("Boundary lifecycle requires a valid positive price zone");
  }
}

function validatePolicy(policy: BoundaryLifecyclePolicy): void {
  const distances = [policy.approachBps, policy.rejectionBps, policy.breakBps, policy.invalidationBps];
  if (distances.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error("Boundary lifecycle basis-point thresholds must be finite and non-negative");
  }
  if (policy.invalidationBps < policy.breakBps) {
    throw new Error("Boundary invalidation threshold cannot be tighter than the break threshold");
  }
  if (!Number.isSafeInteger(policy.breakConfirmations) || policy.breakConfirmations < 1) {
    throw new Error("Boundary break confirmations must be a positive integer");
  }
}

function zoneReferencePrice(zone: PriceZone): number {
  return (zone.low + zone.high) / 2;
}

function bpsToPrice(zone: PriceZone, bps: number): number {
  return zoneReferencePrice(zone) * bps / 10_000;
}

export function distanceToBoundaryZoneBps(price: number, zone: PriceZone): number {
  validateZone(zone);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Boundary distance requires a valid positive price");
  const distance = price < zone.low ? zone.low - price : price > zone.high ? price - zone.high : 0;
  return distance / zoneReferencePrice(zone) * 10_000;
}

function candleTouchesZone(candle: Candle, zone: PriceZone): boolean {
  return candle.high >= zone.low && candle.low <= zone.high;
}

function closesBeyondBreak(
  role: BoundaryRole,
  close: number,
  zone: PriceZone,
  threshold: number,
): boolean {
  return role === "SUPPORT"
    ? close < zone.low - threshold
    : close > zone.high + threshold;
}

function closesOnFavorableSide(
  role: BoundaryRole,
  close: number,
  zone: PriceZone,
  threshold: number,
): boolean {
  return role === "SUPPORT"
    ? close > zone.high + threshold
    : close < zone.low - threshold;
}

/**
 * Evaluate one closed candle against one immutable price boundary.
 *
 * The engine is deliberately pure and closed-candle-only so the same transition
 * semantics can be reused by in-app alerts, scanners, replay/backtests and AI
 * explanations without live-price/repaint drift.
 *
 * Priority is INVALIDATED > BROKEN > REJECTED > TOUCHED > APPROACHING > CREATED.
 */
export function evaluateBoundaryLifecycle(
  boundary: BoundaryDefinition,
  candle: Candle,
  previous?: BoundaryLifecycleEvaluation,
  policy: BoundaryLifecyclePolicy = DEFAULT_BOUNDARY_LIFECYCLE_POLICY,
): BoundaryLifecycleEvaluation {
  if (!boundary.id.trim()) throw new Error("Boundary lifecycle requires an id");
  validateZone(boundary.zone);
  validatePolicy(policy);
  if (!candle.closed || !isFiniteCandle(candle)) {
    throw new Error("Boundary lifecycle only accepts valid closed candles");
  }
  if (previous && previous.boundaryId !== boundary.id) {
    throw new Error("Boundary lifecycle previous state belongs to a different boundary");
  }
  if (previous && candle.closeTime <= previous.candleCloseTime) {
    throw new Error("Boundary lifecycle candles must advance monotonically");
  }

  if (previous?.state === "INVALIDATED") {
    return {
      ...previous,
      previousState: previous.state,
      candleCloseTime: candle.closeTime,
      transition: false,
      distanceToZoneBps: distanceToBoundaryZoneBps(candle.close, boundary.zone),
      touchedThisCandle: candleTouchesZone(candle, boundary.zone),
    };
  }

  const touchedThisCandle = candleTouchesZone(candle, boundary.zone);
  const isNewTouch = touchedThisCandle && previous?.touchedThisCandle !== true;
  const touchCount = (previous?.touchCount ?? 0) + (isNewTouch ? 1 : 0);
  const lastTouchedAt = touchedThisCandle ? candle.closeTime : previous?.lastTouchedAt;
  const distanceToZoneBps = distanceToBoundaryZoneBps(candle.close, boundary.zone);

  const breakThreshold = bpsToPrice(boundary.zone, policy.breakBps);
  const invalidationThreshold = bpsToPrice(boundary.zone, policy.invalidationBps);
  const rejectionThreshold = bpsToPrice(boundary.zone, policy.rejectionBps);
  const broken = closesBeyondBreak(boundary.role, candle.close, boundary.zone, breakThreshold);
  const hardInvalidated = closesBeyondBreak(boundary.role, candle.close, boundary.zone, invalidationThreshold);
  const breakStreak = broken ? (previous?.breakStreak ?? 0) + 1 : 0;

  let state: BoundaryLifecycleState;
  let reason: BoundaryLifecycleReason;

  if (hardInvalidated) {
    state = "INVALIDATED";
    reason = "HARD_INVALIDATION";
  } else if (broken && breakStreak >= policy.breakConfirmations) {
    state = "INVALIDATED";
    reason = "BREAK_PERSISTED";
  } else if (broken) {
    state = "BROKEN";
    reason = "BREAK_CONFIRMED";
  } else {
    const hadRecentTouch = touchedThisCandle || previous?.state === "TOUCHED";
    const rejected = hadRecentTouch
      && closesOnFavorableSide(boundary.role, candle.close, boundary.zone, rejectionThreshold);

    if (rejected) {
      state = "REJECTED";
      reason = "REJECTION_CONFIRMED";
    } else if (touchedThisCandle) {
      state = "TOUCHED";
      reason = "PRICE_TOUCHED";
    } else if (distanceToZoneBps <= policy.approachBps) {
      state = "APPROACHING";
      reason = "PRICE_APPROACHING";
    } else {
      state = "CREATED";
      reason = "NEW_BOUNDARY";
    }
  }

  return {
    boundaryId: boundary.id,
    state,
    previousState: previous?.state,
    reason,
    candleCloseTime: candle.closeTime,
    transition: previous === undefined ? state !== "CREATED" : previous.state !== state,
    distanceToZoneBps,
    touchedThisCandle,
    touchCount,
    breakStreak,
    lastTouchedAt,
  };
}

/**
 * Replay the exact same lifecycle rules over historical closed candles.
 * Consumers can provide a creation cutoff so candles that predate a boundary
 * never contaminate touch/break statistics.
 */
export function evaluateBoundaryLifecycleSeries(
  boundary: BoundaryDefinition,
  candles: readonly Candle[],
  policy: BoundaryLifecyclePolicy = DEFAULT_BOUNDARY_LIFECYCLE_POLICY,
  createdAtCloseTime?: number,
): readonly BoundaryLifecycleEvaluation[] {
  if (createdAtCloseTime !== undefined && (!Number.isSafeInteger(createdAtCloseTime) || createdAtCloseTime <= 0)) {
    throw new Error("Boundary creation cutoff must be a positive integer timestamp");
  }

  const evaluations: BoundaryLifecycleEvaluation[] = [];
  let previous: BoundaryLifecycleEvaluation | undefined;

  for (const candle of candles) {
    if (createdAtCloseTime !== undefined && candle.closeTime < createdAtCloseTime) continue;
    const evaluation = evaluateBoundaryLifecycle(boundary, candle, previous, policy);
    evaluations.push(evaluation);
    previous = evaluation;
  }

  return evaluations;
}
