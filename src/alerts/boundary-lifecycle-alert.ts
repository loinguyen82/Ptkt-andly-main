import { fingerprint } from "@/core/fingerprint";
import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import {
  evaluateFourTabBoundaryLifecycles,
  type FourTabBoundaryKey,
} from "@/features/strategy/fourTabBoundaryLifecycle";
import type { BoundaryLifecycleEvaluation, BoundaryLifecycleState } from "./boundary-lifecycle";

export interface BoundaryLifecycleInAppAlert {
  readonly id: string;
  readonly source: "BOUNDARY_LIFECYCLE";
  readonly boundaryKey: FourTabBoundaryKey;
  readonly boundaryId: string;
  readonly snapshotId: string;
  readonly symbol: string;
  readonly timeframe: string;
  readonly confirmedAt: number;
  readonly direction: "BULLISH" | "BEARISH";
  readonly state: Exclude<BoundaryLifecycleState, "CREATED">;
  readonly reason: BoundaryLifecycleEvaluation["reason"];
  readonly message: string;
}

function boundaryLabel(key: FourTabBoundaryKey): string {
  if (key === "checkpoint") return "checkpoint";
  if (key === "targetX") return "mục tiêu X";
  return "vùng vô hiệu";
}

function stateLabel(state: Exclude<BoundaryLifecycleState, "CREATED">): string {
  if (state === "APPROACHING") return "đang tiếp cận";
  if (state === "TOUCHED") return "đã chạm";
  if (state === "REJECTED") return "đã phản ứng";
  if (state === "BROKEN") return "đã phá";
  return "đã vô hiệu";
}

function transitionAlert(
  snapshot: FourTabAnalysisSnapshot,
  key: FourTabBoundaryKey,
  lifecycle: BoundaryLifecycleEvaluation | undefined,
): BoundaryLifecycleInAppAlert | undefined {
  if (
    !lifecycle
    || lifecycle.state === "CREATED"
    || !lifecycle.transition
    || lifecycle.candleCloseTime !== snapshot.asOfCloseTime
    || snapshot.decisionScenario.direction === "NEUTRAL"
  ) return undefined;

  const state = lifecycle.state;
  const id = `boundary-alert:${fingerprint({
    boundaryId: lifecycle.boundaryId,
    state,
    candleCloseTime: lifecycle.candleCloseTime,
  })}`;
  return {
    id,
    source: "BOUNDARY_LIFECYCLE",
    boundaryKey: key,
    boundaryId: lifecycle.boundaryId,
    snapshotId: snapshot.snapshotId,
    symbol: snapshot.symbol,
    timeframe: snapshot.primaryTimeframe,
    confirmedAt: lifecycle.candleCloseTime,
    direction: snapshot.decisionScenario.direction,
    state,
    reason: lifecycle.reason,
    message: `${snapshot.symbol} ${snapshot.primaryTimeframe} · ${boundaryLabel(key)} ${stateLabel(state)} trên nến đóng.`,
  };
}

/** Emits only the transitions that happened on the snapshot's exact closed candle. */
export function boundaryLifecycleAlerts(
  snapshot: FourTabAnalysisSnapshot,
  candles: readonly Candle[],
): readonly BoundaryLifecycleInAppAlert[] {
  const lifecycle = evaluateFourTabBoundaryLifecycles(snapshot, candles);
  return (["checkpoint", "targetX", "invalidation"] as const)
    .map((key) => transitionAlert(snapshot, key, lifecycle[key]))
    .filter((alert): alert is BoundaryLifecycleInAppAlert => Boolean(alert));
}
