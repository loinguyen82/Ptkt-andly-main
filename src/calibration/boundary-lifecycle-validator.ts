import {
  DEFAULT_BOUNDARY_LIFECYCLE_POLICY,
  evaluateBoundaryLifecycle,
  evaluateBoundaryLifecycleSeries,
  type BoundaryDefinition,
  type BoundaryLifecycleEvaluation,
  type BoundaryLifecyclePolicy,
} from "@/alerts/boundary-lifecycle";
import type { Candle } from "@/core/types";

export type BoundaryLifecycleValidationIssueCode =
  | "REPLAY_LENGTH_MISMATCH"
  | "REPLAY_VALUE_MISMATCH"
  | "NON_MONOTONIC_CUTOFF"
  | "TOUCH_COUNT_REGRESSION"
  | "INVALIDATED_NOT_STICKY"
  | "TRANSITION_FLAG_MISMATCH";

export interface BoundaryLifecycleValidationIssue {
  readonly code: BoundaryLifecycleValidationIssueCode;
  readonly index: number;
  readonly detail: string;
}

export interface BoundaryLifecycleValidationReport {
  readonly valid: boolean;
  readonly boundaryId: string;
  readonly evaluatedBars: number;
  readonly issues: readonly BoundaryLifecycleValidationIssue[];
  readonly finalState?: BoundaryLifecycleEvaluation["state"];
  readonly finalEvaluation?: BoundaryLifecycleEvaluation;
}

function sameEvaluation(left: BoundaryLifecycleEvaluation, right: BoundaryLifecycleEvaluation): boolean {
  return left.boundaryId === right.boundaryId
    && left.state === right.state
    && left.previousState === right.previousState
    && left.reason === right.reason
    && left.candleCloseTime === right.candleCloseTime
    && left.transition === right.transition
    && left.distanceToZoneBps === right.distanceToZoneBps
    && left.touchedThisCandle === right.touchedThisCandle
    && left.touchCount === right.touchCount
    && left.breakStreak === right.breakStreak
    && left.lastTouchedAt === right.lastTouchedAt;
}

/**
 * Independent orchestration validator for the shared boundary engine.
 * It compares batch replay against candle-by-candle live evaluation and checks
 * lifecycle invariants. Any mismatch fails closed instead of producing a score.
 */
export function validateBoundaryLifecycleEngine(
  boundary: BoundaryDefinition,
  candles: readonly Candle[],
  policy: BoundaryLifecyclePolicy = DEFAULT_BOUNDARY_LIFECYCLE_POLICY,
  createdAtCloseTime?: number,
): BoundaryLifecycleValidationReport {
  const replay = evaluateBoundaryLifecycleSeries(boundary, candles, policy, createdAtCloseTime);
  const filteredCandles = candles.filter((candle) =>
    createdAtCloseTime === undefined || candle.closeTime >= createdAtCloseTime,
  );
  const incremental: BoundaryLifecycleEvaluation[] = [];
  let previous: BoundaryLifecycleEvaluation | undefined;
  for (const candle of filteredCandles) {
    const current = evaluateBoundaryLifecycle(boundary, candle, previous, policy);
    incremental.push(current);
    previous = current;
  }

  const issues: BoundaryLifecycleValidationIssue[] = [];
  if (incremental.length !== replay.length) {
    issues.push({
      code: "REPLAY_LENGTH_MISMATCH",
      index: Math.min(incremental.length, replay.length),
      detail: `incremental=${incremental.length}, replay=${replay.length}`,
    });
  }

  const length = Math.min(incremental.length, replay.length);
  for (let index = 0; index < length; index += 1) {
    const current = replay[index];
    const prior = replay[index - 1];
    if (!sameEvaluation(current, incremental[index])) {
      issues.push({ code: "REPLAY_VALUE_MISMATCH", index, detail: `cutoff=${current.candleCloseTime}` });
    }
    if (prior && current.candleCloseTime <= prior.candleCloseTime) {
      issues.push({ code: "NON_MONOTONIC_CUTOFF", index, detail: `cutoff=${current.candleCloseTime}` });
    }
    if (prior && current.touchCount < prior.touchCount) {
      issues.push({ code: "TOUCH_COUNT_REGRESSION", index, detail: `${prior.touchCount}->${current.touchCount}` });
    }
    if (prior?.state === "INVALIDATED" && current.state !== "INVALIDATED") {
      issues.push({ code: "INVALIDATED_NOT_STICKY", index, detail: `${prior.state}->${current.state}` });
    }
    const expectedTransition = prior ? prior.state !== current.state : current.state !== "CREATED";
    if (current.transition !== expectedTransition) {
      issues.push({
        code: "TRANSITION_FLAG_MISMATCH",
        index,
        detail: `state=${current.state}, transition=${String(current.transition)}`,
      });
    }
  }

  const finalEvaluation = replay[replay.length - 1];
  return {
    valid: issues.length === 0,
    boundaryId: boundary.id,
    evaluatedBars: replay.length,
    issues,
    finalState: finalEvaluation?.state,
    finalEvaluation,
  };
}

export function assertBoundaryLifecycleEngineValid(report: BoundaryLifecycleValidationReport): void {
  if (!report.valid) {
    throw new Error(`Boundary lifecycle validation failed: ${report.issues.map((issue) => `${issue.code}@${issue.index}`).join(", ")}`);
  }
}
