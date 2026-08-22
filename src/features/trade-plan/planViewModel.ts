import { fingerprint } from "@/core/fingerprint";
import { isActionableRoute, type FourTabAnalysisSnapshot, type LevelCluster, type ScenarioBranch } from "@/integration/four-tab-snapshot-v2";

export type TradePlanSide = "LONG" | "SHORT";

/** Values that may be copied into the paper-trading form. They never execute an order. */
export interface TradePlanDemoPrefill {
  id: string;
  side: TradePlanSide;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
}

export interface TradePlanLevel {
  id: string;
  role: "ENTRY" | "STOP" | "TARGET";
  label: string;
  low: number;
  high: number;
  price: number;
  rewardRisk?: number;
  reached: boolean;
  sourceCount: number;
  sources: readonly string[];
}

export interface TradePlanHistoryEvent {
  eventKey: string;
  planKey: string;
  snapshotId: string;
  symbol: string;
  timeframe: string;
  asOfCloseTime: number;
  state: FourTabAnalysisSnapshot["decisionScenario"]["state"];
  direction: FourTabAnalysisSnapshot["decisionScenario"]["direction"];
  confidence: FourTabAnalysisSnapshot["decisionScenario"]["confidence"];
  trigger?: string;
  reason?: string;
  entry?: TradePlanLevel;
  stop?: TradePlanLevel;
  targets: readonly TradePlanLevel[];
}

export interface TradePlanView {
  snapshotId: string;
  symbol: string;
  timeframe: string;
  asOfCloseTime: number;
  state: FourTabAnalysisSnapshot["decisionScenario"]["state"];
  direction: FourTabAnalysisSnapshot["decisionScenario"]["direction"];
  confidence: FourTabAnalysisSnapshot["decisionScenario"]["confidence"];
  side?: TradePlanSide;
  actionable: boolean;
  primary?: ScenarioBranch;
  alternative?: ScenarioBranch;
  entry?: TradePlanLevel;
  stop?: TradePlanLevel;
  targets: readonly TradePlanLevel[];
  trigger?: string;
  reason: string;
  currentPrice?: number;
  distanceToEntryPercent?: number;
  event: TradePlanHistoryEvent;
}

function midpoint(cluster: LevelCluster): number {
  return (cluster.zone.low + cluster.zone.high) / 2;
}

function sideOf(direction: FourTabAnalysisSnapshot["decisionScenario"]["direction"]): TradePlanSide | undefined {
  return direction === "BULLISH" ? "LONG" : direction === "BEARISH" ? "SHORT" : undefined;
}

function sameRouteCluster(left: LevelCluster | undefined, right: LevelCluster | undefined): boolean {
  return Boolean(
    left
    && right
    && left.id === right.id
    && left.zone.low === right.zone.low
    && left.zone.high === right.zone.high,
  );
}

function isFartherTarget(
  previous: LevelCluster,
  next: LevelCluster,
  direction: "BULLISH" | "BEARISH",
): boolean {
  return direction === "BULLISH"
    ? next.zone.low > previous.zone.high
    : next.zone.high < previous.zone.low;
}

function orderedTargetClusters(
  direction: "BULLISH" | "BEARISH",
  checkpoint: LevelCluster,
  candidates: readonly (LevelCluster | undefined)[],
): readonly LevelCluster[] {
  const ordered: LevelCluster[] = [];
  let previous = checkpoint;
  for (const candidate of candidates) {
    // TP2/TP3 are optional, but a later target cannot be trusted after a
    // missing or reversed predecessor because the plan must remain a ladder.
    if (!candidate || !isFartherTarget(previous, candidate, direction)) break;
    ordered.push(candidate);
    previous = candidate;
  }
  return ordered;
}

function sourceLabels(cluster: LevelCluster): readonly string[] {
  return [...new Set(cluster.members.map((member) => member.label).filter(Boolean))].slice(0, 4);
}

function level(
  cluster: LevelCluster,
  role: TradePlanLevel["role"],
  label: string,
  direction: "BULLISH" | "BEARISH",
  entry?: number,
  reached = false,
): TradePlanLevel {
  const price = role === "ENTRY"
    ? midpoint(cluster)
    : role === "STOP"
      ? direction === "BULLISH" ? cluster.zone.low : cluster.zone.high
      : direction === "BULLISH" ? cluster.zone.low : cluster.zone.high;
  return {
    id: cluster.id,
    role,
    label,
    low: cluster.zone.low,
    high: cluster.zone.high,
    price,
    reached,
    sourceCount: cluster.independentSourceCount,
    sources: sourceLabels(cluster),
  };
}

function targetLevel(
  cluster: LevelCluster,
  label: string,
  direction: "BULLISH" | "BEARISH",
  entryPrice: number,
  stopPrice: number,
  reached: boolean,
): TradePlanLevel {
  const base = level(cluster, "TARGET", label, direction, entryPrice, reached);
  const risk = Math.abs(entryPrice - stopPrice);
  const reward = Math.abs(base.price - entryPrice);
  return {
    ...base,
    ...(risk > 0 && Number.isFinite(risk) && Number.isFinite(reward) ? { rewardRisk: reward / risk } : {}),
  };
}

function planReason(snapshot: FourTabAnalysisSnapshot, actionable: boolean, displayedRouteMatches: boolean): string {
  if (snapshot.dataCoverage?.label === "THIẾU DỮ LIỆU") return `Thiếu dữ liệu khung ${snapshot.dataCoverage.missingTimeframes.join(", ") || "liên quan"}.`;
  if (snapshot.decisionScenario.state === "INVALIDATED") return snapshot.decisionScenario.invalidationReason ?? "Kịch bản đã bị vô hiệu.";
  if (snapshot.decisionScenario.state === "NO_TRADE") return snapshot.decisionScenario.weakeningReason ?? "Chưa đủ cấu trúc và mức giá để lập kế hoạch.";
  if (!displayedRouteMatches) return "Các mức giá đang đồng bộ lại; chưa dùng route chưa khớp với snapshot hiển thị.";
  if (!actionable) return snapshot.decisionScenario.weakeningReason ?? "Kế hoạch chưa đủ Entry, Stop và mục tiêu hợp lệ.";
  if (snapshot.decisionScenario.state === "WEAKENING") return snapshot.decisionScenario.weakeningReason ?? "Kế hoạch đang yếu đi.";
  return "Kế hoạch có các mốc giá hợp lệ; vẫn cần tuân theo điều kiện xác nhận.";
}

function historyEvent(
  snapshot: FourTabAnalysisSnapshot,
  planKey: string,
  entry: TradePlanLevel | undefined,
  stop: TradePlanLevel | undefined,
  targets: readonly TradePlanLevel[],
  reason: string,
): TradePlanHistoryEvent {
  const scenario = snapshot.decisionScenario;
  const lifecycle = {
    state: scenario.state,
    confirmedAt: scenario.confirmedAt ?? null,
    retestTouchedAt: scenario.retestTouchedAt ?? null,
    reactionConfirmedAt: scenario.reactionConfirmedAt ?? null,
    reachedTargetIds: [...(scenario.reachedTargetIds ?? [])].sort(),
    weakeningReason: scenario.weakeningReason ?? null,
    invalidationReason: scenario.invalidationReason ?? null,
  };
  return {
    eventKey: `plan-event:${fingerprint({ planKey, lifecycle })}`,
    planKey,
    snapshotId: snapshot.snapshotId,
    // Storage and alert APIs accept Binance-style symbols only. Keep the
    // display symbol on the view model but normalize the persisted identity.
    symbol: snapshot.symbol.replace(/[^a-z0-9_]/giu, "").toUpperCase(),
    timeframe: snapshot.primaryTimeframe,
    asOfCloseTime: snapshot.asOfCloseTime,
    state: scenario.state,
    direction: scenario.direction,
    confidence: scenario.confidence,
    ...(scenario.trigger ? { trigger: scenario.trigger } : {}),
    ...(reason ? { reason } : {}),
    ...(entry ? { entry } : {}),
    ...(stop ? { stop } : {}),
    targets,
  };
}

/**
 * Converts the atomic four-tab snapshot to a display-only trade plan. It
 * intentionally never calculates market levels that are absent from engines.
 */
export function buildTradePlanView(snapshot: FourTabAnalysisSnapshot, currentPrice?: number): TradePlanView {
  const scenario = snapshot.decisionScenario;
  const primary = scenario.branches?.find((branch) => branch.type === "PRIMARY");
  const alternative = scenario.branches?.find((branch) => branch.type === "ALTERNATIVE");
  const displayedRouteMatches = Boolean(
    primary
    && sameRouteCluster(primary.checkpoint, snapshot.priceMap.checkpoint)
    && sameRouteCluster(primary.targetX, snapshot.priceMap.targetX)
    && sameRouteCluster(primary.invalidation, snapshot.priceMap.invalidation)
    && sameRouteCluster(primary.targetX, scenario.targetX)
    && sameRouteCluster(primary.invalidation, scenario.invalidation),
  );
  const actionable = Boolean(
    primary
    && scenario.direction === primary.direction
    && snapshot.dataCoverage?.label !== "THIẾU DỮ LIỆU"
    && scenario.state !== "INVALIDATED"
    && scenario.state !== "NO_TRADE"
    && displayedRouteMatches
    && isActionableRoute(primary.direction, primary.checkpoint, primary.targetX, primary.invalidation),
  );
  const displayedTargets = actionable && primary?.checkpoint && (primary.direction === "BULLISH" || primary.direction === "BEARISH")
    ? orderedTargetClusters(primary.direction, primary.checkpoint, [snapshot.priceMap.targetX, snapshot.priceMap.targetY, snapshot.priceMap.targetZ])
    : [];
  const planKey = `plan:${fingerprint({
    symbol: snapshot.symbol,
    timeframe: snapshot.primaryTimeframe,
    direction: scenario.direction,
    checkpoint: primary?.checkpoint ? { id: primary.checkpoint.id, zone: primary.checkpoint.zone } : null,
    invalidation: primary?.invalidation ? { id: primary.invalidation.id, zone: primary.invalidation.zone } : null,
    targets: displayedTargets.map((target) => ({ id: target.id, zone: target.zone })),
  })}`;
  const reason = planReason(snapshot, actionable, displayedRouteMatches);

  if (!actionable || !primary?.checkpoint || !primary.invalidation || !primary.targetX || (primary.direction !== "BULLISH" && primary.direction !== "BEARISH")) {
    const event = historyEvent(snapshot, planKey, undefined, undefined, [], reason);
    return {
      snapshotId: snapshot.snapshotId,
      symbol: snapshot.symbol,
      timeframe: snapshot.primaryTimeframe,
      asOfCloseTime: snapshot.asOfCloseTime,
      state: scenario.state,
      direction: scenario.direction,
      confidence: scenario.confidence,
      actionable: false,
      primary,
      alternative,
      targets: [],
      ...(scenario.trigger ? { trigger: scenario.trigger } : {}),
      reason,
      ...(Number.isFinite(currentPrice) && currentPrice! > 0 ? { currentPrice } : {}),
      event,
    };
  }

  const routeDirection: "BULLISH" | "BEARISH" = primary.direction;
  const entry = level(primary.checkpoint, "ENTRY", "Entry", routeDirection);
  const stop = level(primary.invalidation, "STOP", "Stop loss", routeDirection);
  const reached = new Set(scenario.reachedTargetIds ?? []);
  const mappedTargets = displayedTargets.map((target, index) => targetLevel(
    target,
    `TP${index + 1}`,
    routeDirection,
    entry.price,
    stop.price,
    reached.has(target.id),
  ));
  const validCurrentPrice = Number.isFinite(currentPrice) && currentPrice! > 0 ? currentPrice : undefined;
  const distanceToEntryPercent = validCurrentPrice === undefined
    ? undefined
    : Math.abs(entry.price - validCurrentPrice) / validCurrentPrice * 100;
  const event = historyEvent(snapshot, planKey, entry, stop, mappedTargets, reason);

  return {
    snapshotId: snapshot.snapshotId,
    symbol: snapshot.symbol,
    timeframe: snapshot.primaryTimeframe,
    asOfCloseTime: snapshot.asOfCloseTime,
    state: scenario.state,
    direction: scenario.direction,
    confidence: scenario.confidence,
    side: sideOf(primary.direction),
    actionable: true,
    primary,
    alternative,
    entry,
    stop,
    targets: mappedTargets,
    ...(scenario.trigger ? { trigger: scenario.trigger } : {}),
    reason,
    ...(validCurrentPrice === undefined ? {} : { currentPrice: validCurrentPrice }),
    ...(distanceToEntryPercent === undefined ? {} : { distanceToEntryPercent }),
    event,
  };
}

function finitePrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function validHistoryLevel(value: unknown): value is TradePlanLevel {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<TradePlanLevel>;
  return typeof item.id === "string" && item.id.length > 0
    && (item.role === "ENTRY" || item.role === "STOP" || item.role === "TARGET")
    && typeof item.label === "string" && item.label.length > 0
    && finitePrice(item.low) && finitePrice(item.high) && item.low <= item.high
    && finitePrice(item.price)
    && typeof item.reached === "boolean"
    && Number.isInteger(item.sourceCount) && item.sourceCount >= 0
    && Array.isArray(item.sources) && item.sources.every((source) => typeof source === "string" && source.length <= 120)
    && (item.rewardRisk === undefined || (typeof item.rewardRisk === "number" && Number.isFinite(item.rewardRisk) && item.rewardRisk >= 0));
}

export function isTradePlanHistoryEvent(value: unknown): value is TradePlanHistoryEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<TradePlanHistoryEvent>;
  const routeLevelCount = Number(event.entry !== undefined) + Number(event.stop !== undefined) + (Array.isArray(event.targets) ? event.targets.length : 0);
  if ((event.state === "NO_TRADE" || event.state === "INVALIDATED") && routeLevelCount > 0) return false;
  return typeof event.eventKey === "string" && /^plan-event:[a-z0-9-]+$/iu.test(event.eventKey) && event.eventKey.length <= 160
    && typeof event.planKey === "string" && event.planKey.length <= 160
    && typeof event.snapshotId === "string" && event.snapshotId.length > 0 && event.snapshotId.length <= 240
    && typeof event.symbol === "string" && /^[A-Z0-9_]{2,40}$/u.test(event.symbol)
    && typeof event.timeframe === "string" && event.timeframe.length > 0 && event.timeframe.length <= 20
    && Number.isSafeInteger(event.asOfCloseTime) && event.asOfCloseTime >= 0
    && typeof event.state === "string" && typeof event.direction === "string" && typeof event.confidence === "string"
    && (event.trigger === undefined || (typeof event.trigger === "string" && event.trigger.length <= 240))
    && (event.reason === undefined || (typeof event.reason === "string" && event.reason.length <= 500))
    && (event.entry === undefined || validHistoryLevel(event.entry))
    && (event.stop === undefined || validHistoryLevel(event.stop))
    && Array.isArray(event.targets) && event.targets.length <= 3 && event.targets.every(validHistoryLevel);
}
