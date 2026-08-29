import {
  evaluateBoundaryLifecycleSeries,
  type BoundaryDefinition,
  type BoundaryLifecycleEvaluation,
  type BoundaryLifecyclePolicy,
} from "@/alerts/boundary-lifecycle";
import type { Candle } from "@/core/types";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { boundaryLifecycleFacts } from "./boundaryLifecycleFacts";
import type { StrategyFacts } from "./ruleEngine";

export type FourTabBoundaryKey = "checkpoint" | "targetX" | "invalidation";

export interface FourTabBoundaryLifecycleSet {
  readonly checkpoint?: BoundaryLifecycleEvaluation;
  readonly targetX?: BoundaryLifecycleEvaluation;
  readonly invalidation?: BoundaryLifecycleEvaluation;
}

function primaryRoute(snapshot: FourTabAnalysisSnapshot): {
  checkpoint?: LevelCluster;
  targetX?: LevelCluster;
  invalidation?: LevelCluster;
} {
  const branch = snapshot.decisionScenario.branches?.find((item) =>
    item.type === "PRIMARY" && item.direction === snapshot.decisionScenario.direction,
  );
  return {
    checkpoint: branch?.checkpoint ?? snapshot.priceMap.checkpoint,
    targetX: branch?.targetX ?? snapshot.decisionScenario.targetX ?? snapshot.priceMap.targetX,
    invalidation: branch?.invalidation ?? snapshot.decisionScenario.invalidation ?? snapshot.priceMap.invalidation,
  };
}

function boundaryRole(
  key: FourTabBoundaryKey,
  direction: FourTabAnalysisSnapshot["decisionScenario"]["direction"],
): BoundaryDefinition["role"] | undefined {
  if (direction === "NEUTRAL") return undefined;
  const favorableFloor = direction === "BULLISH" ? "SUPPORT" : "RESISTANCE";
  const favorableCeiling = direction === "BULLISH" ? "RESISTANCE" : "SUPPORT";
  return key === "targetX" ? favorableCeiling : favorableFloor;
}

function boundaryDefinition(
  snapshot: FourTabAnalysisSnapshot,
  key: FourTabBoundaryKey,
  cluster: LevelCluster | undefined,
): BoundaryDefinition | undefined {
  const role = boundaryRole(key, snapshot.decisionScenario.direction);
  if (!cluster || !role || !cluster.id.trim()) return undefined;
  if (!Number.isFinite(cluster.zone.low) || !Number.isFinite(cluster.zone.high) || cluster.zone.low <= 0 || cluster.zone.low > cluster.zone.high) {
    return undefined;
  }
  return {
    id: `four-tab:${snapshot.symbol}:${snapshot.primaryTimeframe}:${key}:${cluster.id}`,
    role,
    zone: cluster.zone,
  };
}

function creationCutoff(snapshot: FourTabAnalysisSnapshot): number {
  const created = snapshot.decisionScenario.createdAtCloseTime;
  return Number.isSafeInteger(created) && (created ?? 0) > 0 && (created ?? 0) <= snapshot.asOfCloseTime
    ? created!
    : snapshot.asOfCloseTime;
}

function exactClosedHistory(snapshot: FourTabAnalysisSnapshot, candles: readonly Candle[]): readonly Candle[] {
  const closed = candles.filter((candle) => candle.closed && candle.closeTime <= snapshot.asOfCloseTime);
  if (closed.length === 0 || closed[closed.length - 1].closeTime !== snapshot.asOfCloseTime) return [];
  return closed;
}

function latestEvaluation(
  definition: BoundaryDefinition | undefined,
  candles: readonly Candle[],
  createdAtCloseTime: number,
  policy?: BoundaryLifecyclePolicy,
): BoundaryLifecycleEvaluation | undefined {
  if (!definition || candles.length === 0) return undefined;
  const replay = evaluateBoundaryLifecycleSeries(definition, candles, policy, createdAtCloseTime);
  return replay[replay.length - 1];
}

/**
 * Derives checkpoint/target/invalidation lifecycle from the exact primary
 * closed-candle history used by the Four-Tab snapshot. No live/forming price is
 * accepted, so live Strategy Alerts and historical Strategy Tester can share
 * identical transition semantics.
 */
export function evaluateFourTabBoundaryLifecycles(
  snapshot: FourTabAnalysisSnapshot,
  candles: readonly Candle[],
  policy?: BoundaryLifecyclePolicy,
): FourTabBoundaryLifecycleSet {
  const history = exactClosedHistory(snapshot, candles);
  if (history.length === 0 || snapshot.decisionScenario.direction === "NEUTRAL") return {};

  const route = primaryRoute(snapshot);
  const createdAt = creationCutoff(snapshot);
  return {
    checkpoint: latestEvaluation(boundaryDefinition(snapshot, "checkpoint", route.checkpoint), history, createdAt, policy),
    targetX: latestEvaluation(boundaryDefinition(snapshot, "targetX", route.targetX), history, createdAt, policy),
    invalidation: latestEvaluation(boundaryDefinition(snapshot, "invalidation", route.invalidation), history, createdAt, policy),
  };
}

export function fourTabBoundaryLifecycleFacts(
  snapshot: FourTabAnalysisSnapshot,
  candles: readonly Candle[],
  policy?: BoundaryLifecyclePolicy,
): StrategyFacts {
  const lifecycle = evaluateFourTabBoundaryLifecycles(snapshot, candles, policy);
  return {
    ...boundaryLifecycleFacts("boundary.checkpoint", lifecycle.checkpoint),
    ...boundaryLifecycleFacts("boundary.targetX", lifecycle.targetX),
    ...boundaryLifecycleFacts("boundary.invalidation", lifecycle.invalidation),
  };
}
