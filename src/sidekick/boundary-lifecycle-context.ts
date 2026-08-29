import type { BoundaryLifecycleEvaluation } from "@/alerts/boundary-lifecycle";
import type { Candle } from "@/core/types";
import { evaluateFourTabBoundaryLifecycles } from "@/features/strategy/fourTabBoundaryLifecycle";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type {
  SidekickBoundaryLifecycle,
  SidekickEngineCluster,
  SidekickWorkspaceContext,
} from "./workspace-context";

function canonicalMarket(value: string): string {
  return value.replace(/[^A-Za-z0-9_]/gu, "").toUpperCase();
}

function lifecycleContext(value: BoundaryLifecycleEvaluation): SidekickBoundaryLifecycle {
  return {
    boundaryId: value.boundaryId,
    state: value.state,
    ...(value.previousState ? { previousState: value.previousState } : {}),
    reason: value.reason,
    candleCloseTime: value.candleCloseTime,
    transition: value.transition,
    distanceToZoneBps: value.distanceToZoneBps,
    touchedThisCandle: value.touchedThisCandle,
    touchCount: value.touchCount,
    breakStreak: value.breakStreak,
    ...(value.lastTouchedAt !== undefined ? { lastTouchedAt: value.lastTouchedAt } : {}),
  };
}

function attachLifecycle(
  cluster: SidekickEngineCluster | undefined,
  lifecycle: BoundaryLifecycleEvaluation | undefined,
): SidekickEngineCluster | undefined {
  return cluster && lifecycle
    ? { ...cluster, lifecycle: lifecycleContext(lifecycle) }
    : cluster;
}

function exactPrimaryHistory(
  workspace: SidekickWorkspaceContext,
  snapshot: FourTabAnalysisSnapshot,
): readonly Candle[] | null {
  if (canonicalMarket(workspace.market.symbol) !== canonicalMarket(snapshot.symbol)) return null;
  if (workspace.market.timeframe.trim().toUpperCase() !== snapshot.primaryTimeframe.trim().toUpperCase()) return null;
  if (workspace.candles.primary.timeframe.trim().toUpperCase() !== snapshot.primaryTimeframe.trim().toUpperCase()) return null;
  if (workspace.market.asOfCloseTime !== undefined && workspace.market.asOfCloseTime !== snapshot.asOfCloseTime) return null;

  const history = workspace.candles.primary.candles
    .filter((candle) => candle.closed && candle.closeTime <= snapshot.asOfCloseTime)
    .map<Candle>((candle) => ({
      openTime: candle.openTime,
      closeTime: candle.closeTime,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.volume,
      closed: true,
    }))
    .sort((left, right) => left.closeTime - right.closeTime);

  if (!history.length || history.at(-1)?.closeTime !== snapshot.asOfCloseTime) return null;
  const createdAt = snapshot.decisionScenario.createdAtCloseTime;
  if (
    createdAt !== undefined
    && Number.isSafeInteger(createdAt)
    && createdAt > 0
    && history[0]!.closeTime > createdAt
  ) return null;
  return history;
}

/**
 * Add deterministic Four-Tab boundary lifecycle facts to the Sidekick workspace.
 *
 * This is fail-closed: when the bounded browser history does not cover the
 * scenario creation cutoff exactly, no lifecycle is attached. The AI must then
 * treat lifecycle as unavailable instead of reconstructing it from a partial
 * candle window.
 */
export function enrichWorkspaceWithBoundaryLifecycles(
  workspace: SidekickWorkspaceContext,
  snapshot: FourTabAnalysisSnapshot | null,
): SidekickWorkspaceContext {
  if (!snapshot || !workspace.engine?.priceMap) return workspace;
  const history = exactPrimaryHistory(workspace, snapshot);
  if (!history) return workspace;

  const lifecycle = evaluateFourTabBoundaryLifecycles(snapshot, history);
  if (!lifecycle.checkpoint && !lifecycle.targetX && !lifecycle.invalidation) return workspace;

  const priceMap = workspace.engine.priceMap;
  return {
    ...workspace,
    engine: {
      ...workspace.engine,
      priceMap: {
        ...priceMap,
        ...(priceMap.checkpoint ? { checkpoint: attachLifecycle(priceMap.checkpoint, lifecycle.checkpoint) } : {}),
        ...(priceMap.targetX ? { targetX: attachLifecycle(priceMap.targetX, lifecycle.targetX) } : {}),
        ...(priceMap.invalidation ? { invalidation: attachLifecycle(priceMap.invalidation, lifecycle.invalidation) } : {}),
      },
    },
  };
}
