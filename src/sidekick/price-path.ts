import { fingerprint } from "../core/fingerprint";
import { SIDEKICK_MIN_ACTION_QUALITY_SCORE, SIDEKICK_MIN_NEAREST_REWARD_RISK } from "./config";
import type {
  EntryProjectionCandidate,
  PricePathEntryMode,
  PricePathRelation,
  PricePathStatus,
  PricePathZonePlaceholder,
  SidekickMarketIdentity,
  SidekickPricePathProjection,
  SidekickPricePathStep,
  SidekickRouteLifecycleState,
} from "./types";

const terminalStates = new Set<EntryProjectionCandidate["state"]>(["FAILED", "EXPIRED", "CANCELLED"]);

const inside = (price: number, zone: { low: number; high: number }) => price >= zone.low && price <= zone.high;
const midpoint = (zone: { mid: number }) => zone.mid;

function favorable(candidate: EntryProjectionCandidate, price: number): boolean {
  return candidate.side === "LONG"
    ? price > candidate.executableEntry.entryZone.mid
    : price < candidate.executableEntry.entryZone.mid;
}

function orderedTargets(candidate: EntryProjectionCandidate) {
  const unique = [...new Map(candidate.targets.map((target) => [target.zoneId, target])).values()]
    .filter((target) => favorable(candidate, midpoint(target.zone)));
  return unique.sort((left, right) => candidate.side === "LONG"
    ? left.zone.mid - right.zone.mid
    : right.zone.mid - left.zone.mid);
}

function relationToRoute(
  candidate: EntryProjectionCandidate,
  currentPrice: number | undefined,
  targets: ReturnType<typeof orderedTargets>,
): PricePathRelation {
  if (!currentPrice || !Number.isFinite(currentPrice) || currentPrice <= 0) return "UNAVAILABLE";
  const invalidation = candidate.invalidation.zone;
  if (candidate.side === "LONG" ? currentPrice < invalidation.low : currentPrice > invalidation.high) return "PAST_INVALIDATION";

  if (targets.some((target) => inside(currentPrice, target.zone))) return "IN_TARGET";
  const lastTarget = targets.at(-1)?.zone;
  if (lastTarget && (candidate.side === "LONG" ? currentPrice > lastTarget.high : currentPrice < lastTarget.low)) return "AFTER_TARGET";

  const entry = candidate.executableEntry.entryZone;
  if (inside(currentPrice, entry)) return "IN_ENTRY";
  const before = candidate.side === "LONG" ? currentPrice < entry.low : currentPrice > entry.high;
  return before ? "BEFORE_ENTRY" : "AFTER_ENTRY";
}

function entryMode(relation: PricePathRelation): PricePathEntryMode {
  if (relation === "BEFORE_ENTRY") return "BREAK_RETEST";
  if (relation === "IN_ENTRY") return "AT_ZONE";
  if (relation === "AFTER_ENTRY" || relation === "IN_TARGET" || relation === "AFTER_TARGET") return "RETEST";
  return "UNAVAILABLE";
}

function projectionStatus(
  candidate: EntryProjectionCandidate,
  relation: PricePathRelation,
  geometryValid: boolean,
  lifecycle: SidekickRouteLifecycleState,
): PricePathStatus {
  if (!geometryValid) return "UNAVAILABLE";
  if (lifecycle.failed) return "FAILED";
  if (relation === "UNAVAILABLE") return "UNAVAILABLE";
  // A live ticker crossing is not a closed-candle invalidation. Keep the route
  // non-actionable until the scenario engine confirms or rejects that close.
  if (relation === "PAST_INVALIDATION") return "CONDITIONAL";
  if (candidate.scenarioType === "ALTERNATIVE") return "CONDITIONAL";
  if (lifecycle.reachedTargetZoneIds.length > 0) return "MANAGING";
  if (lifecycle.reactionConfirmed) return "ENTRY_CONFIRMED";
  return "WAITING";
}

function entrySteps(candidate: EntryProjectionCandidate): Omit<SidekickPricePathStep, "order" | "progress">[] {
  const entry = candidate.executableEntry;
  const directionWord = candidate.side === "LONG" ? "lên trên" : "xuống dưới";
  const holdWord = candidate.side === "LONG" ? "không đóng trở lại dưới vùng" : "không đóng trở lại trên vùng";
  const reactionWord = candidate.side === "LONG" ? "đóng lại phía trên vùng và giữ được đáy" : "đóng lại phía dưới vùng và giữ được đỉnh";
  const shared = { zoneId: entry.entryZoneId, zone: entry.entryZone, zonePlaceholder: "entryZone" as const };

  return [
    {
      ...shared,
      id: `${candidate.id}:entry-trigger`,
      role: "ENTRY_TRIGGER",
      interaction: "BREAK",
      title: "Chờ nến đóng vượt vùng",
      instruction: `Giá cần đóng nến ${directionWord} vùng này; chỉ chạm hoặc đi qua trong nến chưa đủ xác nhận.`,
    },
    {
      ...shared,
      id: `${candidate.id}:entry-retest`,
      role: "ENTRY_RETEST",
      interaction: "RETEST",
      title: "Chờ quay lại kiểm tra",
      instruction: `Sau khi nến đóng vượt, chờ giá quay lại vùng và ${holdWord}.`,
    },
    {
      ...shared,
      id: `${candidate.id}:entry-confirmation`,
      role: "ENTRY_CONFIRMATION",
      interaction: "WAIT_REACTION",
      title: "Chờ phản ứng rồi mới vào",
      instruction: `Chỉ cân nhắc vào khi nến ${reactionWord}.`,
    },
  ];
}

function targetPlaceholder(label: "X" | "Y" | "Z"): Exclude<PricePathZonePlaceholder, "entryZone" | "invalidationZone"> {
  return `target${label}` as const;
}

export function buildSidekickRouteId(candidate: EntryProjectionCandidate): string {
  return `route:${fingerprint({
    version: 2,
    side: candidate.side,
    scenarioType: candidate.scenarioType,
    chartTimeframe: candidate.chartTimeframe,
    sourceTimeframe: candidate.sourceTimeframe,
    createdAtCloseTime: candidate.createdAtCloseTime,
    entryZoneId: candidate.executableEntry.entryZoneId,
    entryZone: candidate.executableEntry.entryZone,
    invalidationZoneId: candidate.invalidation.zoneId,
    invalidationZone: candidate.invalidation.zone,
    targets: orderedTargets(candidate).map((target) => ({ label: target.label, zoneId: target.zoneId, zone: target.zone })),
  })}`;
}

function authoritativeReachedTargetIds(
  candidate: EntryProjectionCandidate,
  targets: ReturnType<typeof orderedTargets>,
): readonly string[] {
  const reached = new Set(candidate.reachedTargetZoneIds ?? []);
  if (!candidate.reachedTargetZoneIds && candidate.state === "TARGET_X_REACHED" && targets[0]) reached.add(targets[0].zoneId);
  if (!candidate.reachedTargetZoneIds && candidate.state === "TARGET_Y_REACHED") {
    for (const target of targets.slice(0, 2)) reached.add(target.zoneId);
  }
  return targets.map((target) => target.zoneId).filter((zoneId) => reached.has(zoneId));
}

function advanceLifecycle(
  candidate: EntryProjectionCandidate,
  targets: ReturnType<typeof orderedTargets>,
  geometryValid: boolean,
  previous?: SidekickRouteLifecycleState,
): SidekickRouteLifecycleState {
  const routeId = buildSidekickRouteId(candidate);
  const activePrevious = previous?.routeId === routeId ? previous : undefined;
  const triggerStates = ["BREAK_CONFIRMED", "REACTION_FORMING", "REACTION_CONFIRMED", "TARGET_X_REACHED", "TARGET_Y_REACHED"];
  const retestStates = ["REACTION_FORMING", "REACTION_CONFIRMED", "TARGET_X_REACHED", "TARGET_Y_REACHED"];
  const reactionStates = ["REACTION_CONFIRMED", "TARGET_X_REACHED", "TARGET_Y_REACHED"];
  const triggerConfirmed = Boolean(activePrevious?.triggerConfirmed || triggerStates.includes(candidate.state));
  const retestObserved = Boolean(
    activePrevious?.retestObserved
    || retestStates.includes(candidate.state),
  );
  const reactionConfirmed = Boolean(activePrevious?.reactionConfirmed || reactionStates.includes(candidate.state));
  const reachedTargets = new Set(activePrevious?.reachedTargetZoneIds ?? []);
  for (const targetId of authoritativeReachedTargetIds(candidate, targets)) reachedTargets.add(targetId);

  const failed = Boolean(
    activePrevious?.failed
    || terminalStates.has(candidate.state),
  );
  const reachedTargetZoneIds = targets.map((target) => target.zoneId).filter((zoneId) => reachedTargets.has(zoneId));
  const changed = !activePrevious
    || activePrevious.triggerConfirmed !== triggerConfirmed
    || activePrevious.retestObserved !== retestObserved
    || activePrevious.reactionConfirmed !== reactionConfirmed
    || activePrevious.failed !== failed
    || activePrevious.reachedTargetZoneIds.join("|") !== reachedTargetZoneIds.join("|");

  return {
    routeId,
    revision: (activePrevious?.revision ?? 0) + (changed && geometryValid ? 1 : 0),
    triggerConfirmed,
    retestObserved,
    reactionConfirmed,
    reachedTargetZoneIds,
    failed,
  };
}

function stepIsCompleted(
  step: Omit<SidekickPricePathStep, "progress">,
  lifecycle: SidekickRouteLifecycleState,
): boolean {
  if (step.role === "ENTRY_TRIGGER") return lifecycle.triggerConfirmed;
  if (step.role === "ENTRY_RETEST") return lifecycle.retestObserved;
  if (step.role === "ENTRY_CONFIRMATION") return lifecycle.reactionConfirmed;
  return lifecycle.reachedTargetZoneIds.includes(step.zoneId);
}

function withProgress(
  lifecycle: SidekickRouteLifecycleState,
  steps: readonly Omit<SidekickPricePathStep, "progress">[],
): readonly SidekickPricePathStep[] {
  if (lifecycle.failed) return steps.map((step) => ({ ...step, progress: "LATER" }));
  const current = steps.findIndex((step) => !stepIsCompleted(step, lifecycle));
  if (current < 0) return steps.map((step) => ({ ...step, progress: "DONE" }));
  return steps.map((step, index) => ({
    ...step,
    progress: stepIsCompleted(step, lifecycle)
      ? "DONE"
      : index === current
        ? "CURRENT"
        : index === current + 1
          ? "NEXT"
          : "LATER",
  }));
}

function distanceToZonePercent(currentPrice: number | undefined, zone: { low: number; high: number }): number | undefined {
  if (!currentPrice || !Number.isFinite(currentPrice) || currentPrice <= 0) return undefined;
  if (inside(currentPrice, zone)) return 0;
  const distance = currentPrice < zone.low ? zone.low - currentPrice : currentPrice - zone.high;
  return distance / currentPrice * 100;
}

function statusSummary(status: PricePathStatus, side: EntryProjectionCandidate["side"], relation: PricePathRelation, scenarioType: EntryProjectionCandidate["scenarioType"]): string {
  if (status === "FAILED") return "Mốc bảo vệ đã bị xuyên; không tiếp tục theo kịch bản này.";
  if (status === "UNAVAILABLE") return "Chưa đủ dữ liệu để dựng đường giá an toàn.";
  if (relation === "PAST_INVALIDATION") return "Giá trực tiếp đã đi qua mốc bảo vệ; chờ nến đóng xác nhận trước khi dừng kịch bản.";
  if (status === "CONDITIONAL" && scenarioType === "ALTERNATIVE") return "Đây là đường dự phòng, chỉ dùng khi kịch bản chính không còn đúng.";
  if (status === "ENTRY_CONFIRMED") return `Phản ứng ${side === "LONG" ? "mua" : "bán"} đã được xác nhận; theo dõi các vùng chốt lời phía trước.`;
  if (status === "MANAGING") return "Giá đã đi vào vùng mục tiêu; ưu tiên quản lý lệnh thay vì mở đuổi.";
  return "Đây là đường giá có điều kiện; cần chờ từng bước xác nhận trước khi cân nhắc vào lệnh.";
}

export function buildMarketIdentity(snapshot: {
  snapshotId: string;
  symbol: string;
  primaryTimeframe: string;
  asOfCloseTime: number;
}): SidekickMarketIdentity {
  const identity = {
    snapshotId: snapshot.snapshotId,
    symbol: snapshot.symbol,
    timeframe: snapshot.primaryTimeframe,
    asOfCloseTime: snapshot.asOfCloseTime,
  };
  return { ...identity, fingerprint: `market:${fingerprint(identity)}` };
}

export function buildPricePathProjection(
  candidate: EntryProjectionCandidate,
  currentPrice?: number,
  previousLifecycle?: SidekickRouteLifecycleState,
): SidekickPricePathProjection {
  const targets = orderedTargets(candidate);
  const invalidationIsCorrectSide = candidate.side === "LONG"
    ? candidate.invalidation.zone.high < candidate.executableEntry.entryZone.low
    : candidate.invalidation.zone.low > candidate.executableEntry.entryZone.high;
  const geometryValid = invalidationIsCorrectSide && targets.length > 0;
  const relation = relationToRoute(candidate, currentPrice, targets);
  const mode = entryMode(relation);
  const lifecycle = advanceLifecycle(candidate, targets, geometryValid, previousLifecycle);
  const status = projectionStatus(candidate, relation, geometryValid, lifecycle);
  const rawSteps = !geometryValid
    ? []
    : [
      ...entrySteps(candidate),
      ...targets.map((target, index) => ({
        id: `${candidate.id}:target-${target.label.toLowerCase()}`,
        order: 0,
        role: "TARGET" as const,
        interaction: "TARGET" as const,
        zoneId: target.zoneId,
        zone: target.zone,
        zonePlaceholder: targetPlaceholder(target.label),
        title: index === 0 ? "Mục tiêu gần" : index === 1 ? "Mục tiêu tiếp theo" : "Mục tiêu xa hơn",
        instruction: index === 0 ? "Có thể chốt một phần và bảo vệ phần còn lại." : "Chỉ theo dõi nếu bước trước vẫn giữ được.",
      })),
    ].map((step, order) => ({ ...step, order }));
  const steps = withProgress(lifecycle, rawSteps);
  const currentStep = steps.find((step) => step.progress === "CURRENT");
  const completedSteps = steps.filter((step) => step.progress === "DONE").length;
  const progress = {
    completed: completedSteps,
    total: steps.length,
    percent: steps.length > 0 ? Math.round(completedSteps / steps.length * 100) : 0,
    currentStepId: currentStep?.id,
    distanceToCurrentPercent: currentStep ? distanceToZonePercent(currentPrice, currentStep.zone) : undefined,
  };
  const warnings = [
    ...(candidate.scenarioType === "ALTERNATIVE" ? ["Chỉ dùng sau khi kịch bản chính không còn đúng."] : []),
    ...(currentPrice && Number.isFinite(currentPrice) && currentPrice > 0
      && distanceToZonePercent(currentPrice, candidate.executableEntry.entryZone)! > 5
      ? ["Giá đang cách xa vùng vào; không mở lệnh đuổi theo."]
      : []),
    ...(candidate.setupQuality.score < SIDEKICK_MIN_ACTION_QUALITY_SCORE
      ? ["Mức độ rõ ràng chưa đạt ngưỡng để Sidekick đưa ra tín hiệu hành động."]
      : []),
    ...(targets[0]?.rewardRisk !== undefined && targets[0].rewardRisk < 1
      ? ["Đích gần chưa bù được khoảng tới mốc dừng; không coi đây là tỷ lệ hấp dẫn."]
      : []),
    ...(!geometryValid ? ["Các vùng giá không tạo thành một lộ trình cùng hướng hợp lệ."] : []),
    ...(relation === "UNAVAILABLE" ? ["Chưa có giá hiện tại hợp lệ."] : []),
    ...(relation === "PAST_INVALIDATION" ? ["Giá đang ở phía ngoài mốc bảo vệ; chờ nến đóng xác nhận trạng thái."] : []),
  ];
  const projectionKey = {
    version: 6,
    snapshotId: candidate.snapshotId,
    candidateId: candidate.id,
    stateVersion: candidate.stateVersion,
    side: candidate.side,
    relation,
    mode,
    routeId: lifecycle.routeId,
    steps: steps.map((step) => [step.id, step.zoneId, step.role]),
    failureZoneId: candidate.invalidation.zoneId,
  };

  return {
    projectionId: `path:${fingerprint(projectionKey)}`,
    routeId: lifecycle.routeId,
    snapshotId: candidate.snapshotId,
    candidateId: candidate.id,
    stateVersion: candidate.stateVersion,
    side: candidate.side,
    observedPrice: currentPrice && Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : undefined,
    relation,
    entryMode: mode,
    status,
    summary: statusSummary(status, candidate.side, relation, candidate.scenarioType),
    lifecycle,
    progress,
    steps,
    failure: {
      id: `${candidate.id}:failure`,
      role: "FAILURE",
      interaction: "CANCEL",
      zoneId: candidate.invalidation.zoneId,
      zone: candidate.invalidation.zone,
      zonePlaceholder: "invalidationZone",
      title: "Nếu vùng này không giữ",
      instruction: candidate.side === "LONG"
        ? "Bỏ kịch bản nếu nến đóng dưới vùng này."
        : "Bỏ kịch bản nếu nến đóng trên vùng này.",
    },
    warnings,
  };
}

export function projectionZoneIds(projection: SidekickPricePathProjection): readonly string[] {
  return [...new Set([...projection.steps.map((step) => step.zoneId), projection.failure.zoneId])];
}

export function deterministicDecision(candidate: EntryProjectionCandidate, projection: SidekickPricePathProjection) {
  const nearestTargetStep = projection.steps.find((step) => step.role === "TARGET");
  const nearestRewardRisk = candidate.targets.find((target) => target.zoneId === nearestTargetStep?.zoneId)?.rewardRisk ?? 0;
  const passesSafetyGate = candidate.setupQuality.score >= SIDEKICK_MIN_ACTION_QUALITY_SCORE
    && nearestRewardRisk >= SIDEKICK_MIN_NEAREST_REWARD_RISK;
  return candidate.scenarioType === "PRIMARY" && projection.status === "ENTRY_CONFIRMED" && passesSafetyGate
    ? candidate.side
    : "WAIT" as const;
}
