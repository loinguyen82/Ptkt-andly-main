import type { Candle } from "@/core/types";
import { isActionableRoute, type LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { fingerprint } from "@/core/fingerprint";

export type ScenarioDirection = "BULLISH" | "BEARISH" | "NEUTRAL";
export type ScenarioState = "WAIT" | "WATCH" | "FORMING" | "CONFIRMED" | "RETESTING" | "REACTION_CONFIRMED" | "WEAKENING" | "INVALIDATED" | "NO_TRADE";
export type ScenarioClosedCandle = Pick<Candle, "closeTime" | "open" | "high" | "low" | "close" | "closed">;
export interface ScenarioInput { symbol: string; timeframe: string; direction: ScenarioDirection; asOfCloseTime: number; close: number; latestClosedCandle?: ScenarioClosedCandle; trigger?: LevelCluster; invalidation?: LevelCluster; targetX?: LevelCluster; targetY?: LevelCluster; targetZ?: LevelCluster; lifecycleId?: string; structureClear: boolean; }
export interface StatefulScenario { id: string; state: ScenarioState; direction: ScenarioDirection; createdAtCloseTime: number; lastUpdatedCloseTime: number; inputFingerprint: string; triggerHoldCount: number; confirmedAt?: number; retestTouchedAt?: number; reactionConfirmedAt?: number; reachedTargets: readonly string[]; weakeningReason?: string; invalidationReason?: string; targetX?: LevelCluster; invalidation?: LevelCluster; }

function zoneMidpoint(cluster: LevelCluster): number { return (cluster.zone.low + cluster.zone.high) / 2; }
function scenarioId(input: ScenarioInput): string { return `scenario:${fingerprint([input.symbol, input.timeframe, input.direction, input.trigger?.id ?? null, input.invalidation?.id ?? null, input.lifecycleId ?? null])}`; }
function scenarioInputFingerprint(input: ScenarioInput): string {
  return fingerprint({
    direction: input.direction,
    asOfCloseTime: input.asOfCloseTime,
    close: input.close,
    structureClear: input.structureClear,
    trigger: input.trigger ? { id: input.trigger.id, zone: input.trigger.zone } : null,
    invalidation: input.invalidation ? { id: input.invalidation.id, zone: input.invalidation.zone } : null,
    targetX: input.targetX ? { id: input.targetX.id, zone: input.targetX.zone } : null,
    targetY: input.targetY ? { id: input.targetY.id, zone: input.targetY.zone } : null,
    targetZ: input.targetZ ? { id: input.targetZ.id, zone: input.targetZ.zone } : null,
    lifecycleId: input.lifecycleId ?? null,
    latestClosedCandle: input.latestClosedCandle ?? null,
  });
}
function validCluster(cluster: LevelCluster | undefined): boolean {
  return Boolean(cluster && cluster.id.trim() && Number.isFinite(cluster.zone.low) && Number.isFinite(cluster.zone.high) && cluster.zone.low <= cluster.zone.high);
}

function validClosedCandle(candle: ScenarioClosedCandle, input: ScenarioInput): boolean {
  return candle.closed
    && candle.closeTime === input.asOfCloseTime
    && candle.close === input.close
    && [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)
    && candle.low <= Math.min(candle.open, candle.close)
    && candle.high >= Math.max(candle.open, candle.close);
}

function overlapsTrigger(candle: ScenarioClosedCandle, trigger: LevelCluster): boolean {
  return candle.low <= trigger.zone.high && candle.high >= trigger.zone.low;
}

function closesOnFavorableSide(candle: ScenarioClosedCandle, trigger: LevelCluster, bullish: boolean): boolean {
  return bullish ? candle.close >= trigger.zone.high : candle.close <= trigger.zone.low;
}

function hasFavorableBody(candle: ScenarioClosedCandle, bullish: boolean): boolean {
  return bullish ? candle.close > candle.open : candle.close < candle.open;
}

function targetReached(
  target: LevelCluster,
  input: ScenarioInput,
  bullish: boolean,
  confirmedAt: number,
): boolean {
  const midpoint = zoneMidpoint(target);
  const candle = input.latestClosedCandle;
  // On candles after confirmation, the completed high/low is safe evidence that
  // price actually traded through the target even when the candle later closed
  // back inside. On the confirmation candle itself, only use the close because
  // intrabar ordering relative to the confirming close is unknowable.
  if (candle && input.asOfCloseTime > confirmedAt) {
    return bullish ? candle.high >= midpoint : candle.low <= midpoint;
  }
  return bullish ? input.close >= midpoint : input.close <= midpoint;
}

export class ScenarioEngineV2 {
  private readonly scenarios = new Map<string, StatefulScenario>();

  constructor(private readonly maxTrackedScenarios = 512) {
    if (!Number.isInteger(maxTrackedScenarios) || maxTrackedScenarios < 1) throw new Error("Invalid scenario retention limit");
  }

  private store(id: string, scenario: StatefulScenario): StatefulScenario {
    this.scenarios.delete(id);
    this.scenarios.set(id, scenario);
    while (this.scenarios.size > this.maxTrackedScenarios) {
      const oldest = this.scenarios.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.scenarios.delete(oldest);
    }
    return scenario;
  }

  update(input: ScenarioInput): StatefulScenario {
    if (!input.symbol.trim() || !input.timeframe.trim() || !Number.isFinite(input.asOfCloseTime) || input.asOfCloseTime < 0 || !Number.isFinite(input.close)) throw new Error("Invalid scenario input");
    if (input.latestClosedCandle && !validClosedCandle(input.latestClosedCandle, input)) throw new Error("Invalid closed scenario candle");
    const id = scenarioId(input); const prior = this.scenarios.get(id); const inputFingerprint = scenarioInputFingerprint(input);
    if (prior && input.asOfCloseTime < prior.lastUpdatedCloseTime) return prior;
    if (prior && input.asOfCloseTime === prior.lastUpdatedCloseTime && prior.inputFingerprint === inputFingerprint) return prior;
    const sameCutoffReevaluation = Boolean(prior && input.asOfCloseTime === prior.lastUpdatedCloseTime);
    const triggerValid = validCluster(input.trigger); const invalidationValid = validCluster(input.invalidation);
    const targets = [input.targetX, input.targetY, input.targetZ].filter((target): target is LevelCluster => target !== undefined);
    const targetChainComplete = (!input.targetY || Boolean(input.targetX)) && (!input.targetZ || Boolean(input.targetY));
    const targetValid = Boolean(input.targetX) && targetChainComplete && targets.every((target, index) => {
      if (!triggerValid || !validCluster(target)) return false;
      const previous = index === 0 ? input.trigger! : targets[index - 1];
      return input.direction === "BULLISH"
        ? target.zone.low > previous.zone.high
        : input.direction === "BEARISH" && target.zone.high < previous.zone.low;
    });
    const actionableRoute = isActionableRoute(
      input.direction,
      input.trigger,
      input.targetX,
      input.invalidation,
    );
    const geometryValid = triggerValid && invalidationValid && targetValid && actionableRoute;
    if (input.direction === "NEUTRAL" || !input.structureClear || !geometryValid) {
      const weakeningReason = input.direction === "NEUTRAL"
        ? "Chưa có hướng chính rõ ràng"
        : !input.structureClear
          ? "Chưa đủ dữ liệu xác nhận cấu trúc"
          : !triggerValid || !invalidationValid
            ? "Thiếu vùng theo dõi hoặc mốc bỏ kịch bản hợp lệ"
            : !input.targetX
              ? "Chưa có mục tiêu hợp lệ cho kịch bản"
            : !targetValid
              ? "Mục tiêu đang chồng lên vùng theo dõi"
              : "Mốc bỏ kịch bản đang chồng lên vùng theo dõi";
      const noTrade: StatefulScenario = { id, state: "NO_TRADE", direction: input.direction, createdAtCloseTime: prior?.createdAtCloseTime ?? input.asOfCloseTime, lastUpdatedCloseTime: input.asOfCloseTime, inputFingerprint, triggerHoldCount: 0, reachedTargets: prior?.reachedTargets ?? [], weakeningReason };
      return this.store(id, noTrade);
    }
    if (prior?.state === "INVALIDATED") {
      const terminal = { ...prior, lastUpdatedCloseTime: input.asOfCloseTime };
      return this.store(id, terminal);
    }
    const bullish = input.direction === "BULLISH"; const triggerPrice = bullish ? input.trigger!.zone.high : input.trigger!.zone.low; const invalidationPrice = bullish ? input.invalidation!.zone.low : input.invalidation!.zone.high; const triggerHeld = bullish ? input.close >= triggerPrice : input.close <= triggerPrice; const invalidated = bullish ? input.close <= invalidationPrice : input.close >= invalidationPrice; const triggerLost = bullish ? input.close < input.trigger!.zone.low : input.close > input.trigger!.zone.high;
    const base = prior ?? { id, state: "WAIT" as ScenarioState, direction: input.direction, createdAtCloseTime: input.asOfCloseTime, lastUpdatedCloseTime: input.asOfCloseTime, inputFingerprint, triggerHoldCount: 0, reachedTargets: [] };
    let state: ScenarioState = base.state; const triggerHoldCount = triggerHeld ? sameCutoffReevaluation ? Math.max(1, base.triggerHoldCount) : base.triggerHoldCount + 1 : 0; let confirmedAt = base.confirmedAt; let retestTouchedAt = base.retestTouchedAt; let reactionConfirmedAt = base.reactionConfirmedAt; let invalidationReason = base.invalidationReason; let weakeningReason: string | undefined;
    if (invalidated) {
      state = "INVALIDATED";
      invalidationReason = "Đóng nến vượt mức vô hiệu";
    } else if (confirmedAt === undefined) {
      if (triggerHoldCount >= 2) {
        state = "CONFIRMED";
        confirmedAt = input.asOfCloseTime;
      } else if (triggerHeld) state = "FORMING";
      else state = "WATCH";
    } else {
      const candle = input.latestClosedCandle;
      const laterRetest = Boolean(candle && input.asOfCloseTime > confirmedAt && overlapsTrigger(candle, input.trigger!));
      const firstRetestNow = laterRetest && retestTouchedAt === undefined;
      if (laterRetest) retestTouchedAt ??= input.asOfCloseTime;
      const reactionConfirmed = Boolean(
        candle
        && retestTouchedAt !== undefined
        && input.asOfCloseTime >= retestTouchedAt
        && closesOnFavorableSide(candle, input.trigger!, bullish)
        && hasFavorableBody(candle, bullish),
      );

      if (reactionConfirmed) {
        state = "REACTION_CONFIRMED";
        reactionConfirmedAt ??= input.asOfCloseTime;
      } else if (firstRetestNow) state = "RETESTING";
      else if (triggerLost) {
        state = "WEAKENING";
        weakeningReason = "Giá đóng cửa không còn giữ được vùng kích hoạt";
      } else if (retestTouchedAt !== undefined && reactionConfirmedAt === undefined) state = "RETESTING";
      else if (base.state === "WEAKENING") {
        state = "WEAKENING";
        weakeningReason = base.weakeningReason ?? "Giá đóng cửa chưa lấy lại vùng kích hoạt";
      } else if (reactionConfirmedAt !== undefined) state = "REACTION_CONFIRMED";
      else state = "CONFIRMED";
    }
    const reachedTargets = confirmedAt === undefined
      ? base.reachedTargets
      : targets.reduce<readonly string[]>((reached, target) => {
        const hit = targetReached(target, input, bullish, confirmedAt);
        return hit ? [...new Set([...reached, target.id])] : reached;
      }, base.reachedTargets);
    const next: StatefulScenario = { ...base, state, lastUpdatedCloseTime: input.asOfCloseTime, inputFingerprint, triggerHoldCount, confirmedAt, retestTouchedAt, reactionConfirmedAt, weakeningReason, invalidationReason, targetX: input.targetX, invalidation: input.invalidation, reachedTargets };
    return this.store(id, next);
  }
}
