import type { FourTabAnalysisSnapshot, LevelCluster, ScenarioBranch } from "../integration/four-tab-snapshot-v2";
import { toPriceZone, type EntryProjectionCandidate, type ProjectedEntryState, type SidekickSide } from "./types";

const side = (direction: ScenarioBranch["direction"]): SidekickSide | null => direction === "BULLISH" ? "LONG" : direction === "BEARISH" ? "SHORT" : null;

const state = (value: FourTabAnalysisSnapshot["decisionScenario"]["state"]): ProjectedEntryState => ({
  WAIT: "PROJECTED",
  WATCH: "APPROACHING",
  FORMING: "ACTIVE",
  // Scenario CONFIRMED means the breakout trigger received enough closed-candle
  // confirmation. It does not prove that price has retested the zone and bounced.
  CONFIRMED: "BREAK_CONFIRMED",
  RETESTING: "REACTION_FORMING",
  REACTION_CONFIRMED: "REACTION_CONFIRMED",
  WEAKENING: "ACTIVE",
  INVALIDATED: "FAILED",
  NO_TRADE: "CANCELLED",
} as const)[value];

function branchState(
  branch: ScenarioBranch,
  value: FourTabAnalysisSnapshot["decisionScenario"]["state"],
  reachedTargetIds: readonly string[] = [],
  orderedTargetIds: readonly string[] = [],
): ProjectedEntryState {
  if (branch.type === "PRIMARY") {
    const reachedCount = orderedTargetIds.filter((targetId) => reachedTargetIds.includes(targetId)).length;
    if (reachedCount >= 2) return "TARGET_Y_REACHED";
    if (reachedCount === 1) return "TARGET_X_REACHED";
    return state(value);
  }
  if (value === "NO_TRADE") return "CANCELLED";
  // An alternative is conditional on the primary thesis failing. It must not
  // inherit a FORMING/CONFIRMED lifecycle from the primary branch.
  return value === "INVALIDATED" ? "ACTIVE" : "PROJECTED";
}

const quality = {
  "Thấp": [25, "YẾU"],
  "Trung bình": [50, "TRUNG_BÌNH"],
  "Khá": [70, "KHÁ"],
  "Cao": [90, "TỐT"],
} as const;

function uniqueTargets(branch: ScenarioBranch, snapshot: FourTabAnalysisSnapshot) {
  const candidates = branch.type === "PRIMARY"
    ? [branch.targetX, snapshot.priceMap.targetY, snapshot.priceMap.targetZ]
    : [branch.targetX];
  const available = candidates.filter((item): item is LevelCluster => Boolean(item));
  const unique = [...new Map(available.map((item) => [item.id, item])).values()];
  return unique.slice(0, 3);
}

function primarySourceTimeframe(
  primaryTimeframe: string,
  member: LevelCluster["members"][number] | undefined,
): string {
  // Four-tab protected Trendline/Fib/Ichimoku snapshots are evaluated on the
  // primary thesis timeframe. Pivot Points are the deliberate exception: the
  // current PTKT Pivot contract is Daily and must keep that provenance even
  // when its level becomes an entry on an intraday chart.
  return member?.engineId === "PIVOT" ? "1D" : primaryTimeframe;
}

function reachability(entryPrice: number, currentPrice: number | undefined, obstacleCount: number) {
  if (!currentPrice || !Number.isFinite(currentPrice) || currentPrice <= 0) {
    return { score: 0, label: "CHƯA_CÓ_GIÁ" as const, obstacleCount };
  }
  const referencePrice = currentPrice;
  const distancePercent = Math.abs(entryPrice - referencePrice) / Math.max(referencePrice, Number.EPSILON) * 100;
  const score = Math.round(Math.max(0, Math.min(100, 100 - distancePercent * 12 - obstacleCount * 12)));
  const label = distancePercent <= 0.1
    ? "ĐÃ_CHẠM" as const
    : distancePercent <= 0.75
      ? "ĐANG_TIẾP_CẬN" as const
      : distancePercent <= 5
        ? "CÓ_THỂ_TIẾP_CẬN" as const
        : "KHÓ_TIẾP_CẬN" as const;
  return { score, label, distancePercent, obstacleCount };
}

function branchChartObjectIds(branch: ScenarioBranch, targets: readonly { zoneId: string }[], snapshot: FourTabAnalysisSnapshot): readonly string[] {
  const routeMemberIdentities = new Set([
    ...(branch.checkpoint?.members ?? []),
    ...(branch.invalidation?.members ?? []),
    ...targets.flatMap((target) => {
      const cluster = [branch.targetX, snapshot.priceMap.targetY, snapshot.priceMap.targetZ]
        .find((item) => item?.id === target.zoneId);
      return cluster?.members ?? [];
    }),
  ].map((member) => `${member.engineId}\u0000${member.snapshotId}\u0000${member.id}`));

  return [...new Set((snapshot.chartObjects ?? [])
    .filter((object) => routeMemberIdentities.has(`${object.sourceEngine}\u0000${object.sourceSnapshotId}\u0000${object.objectId}`))
    .map((object) => object.objectId))];
}

export function adaptFourTabSnapshot(snapshot: FourTabAnalysisSnapshot, currentPrice?: number): readonly EntryProjectionCandidate[] {
  return (snapshot.decisionScenario.branches ?? []).flatMap((branch, index) => {
    const candidateSide = side(branch.direction);
    if (!candidateSide || branch.type === "NO_TRADE" || !branch.checkpoint || !branch.targetX || !branch.invalidation) return [];

    const entry = toPriceZone(branch.checkpoint.zone);
    const invalidation = toPriceZone(branch.invalidation.zone);
    const risk = Math.max(Math.abs(entry.mid - invalidation.mid), Number.EPSILON);
    const labels = ["X", "Y", "Z"] as const;
    const targets = uniqueTargets(branch, snapshot).map((target, targetIndex) => ({
      label: labels[targetIndex],
      zoneId: target.id,
      zone: toPriceZone(target.zone),
      rewardRisk: Math.abs(toPriceZone(target.zone).mid - entry.mid) / risk,
    }));
    const reachedTargetZoneIds = branch.type === "PRIMARY"
      ? targets.map((target) => target.zoneId).filter((targetId) => snapshot.decisionScenario.reachedTargetIds?.includes(targetId))
      : [];
    const [qualityScore, qualityLabel] = quality[snapshot.decisionScenario.confidence];
    const firstMember = branch.checkpoint.members[0];

    return [{
      id: `${snapshot.snapshotId}:${branch.type}:${candidateSide}:${index}`,
      snapshotId: snapshot.snapshotId,
      stateVersion: snapshot.asOfCloseTime,
      side: candidateSide,
      state: branchState(branch, snapshot.decisionScenario.state, reachedTargetZoneIds, targets.map((target) => target.zoneId)),
      scenarioType: branch.type,
      chartTimeframe: snapshot.primaryTimeframe,
      sourceTimeframe: primarySourceTimeframe(snapshot.primaryTimeframe, firstMember),
      primarySource: {
        engineId: firstMember?.engineId ?? "FOUR_TAB",
        objectId: firstMember?.id ?? branch.checkpoint.id,
        label: firstMember?.label ?? branch.reason,
      },
      executableEntry: {
        displayPrice: entry.mid,
        entryZoneId: branch.checkpoint.id,
        entryZone: entry,
        orderIntent: snapshot.decisionScenario.state === "REACTION_CONFIRMED"
          ? "LIMIT_WAIT"
          : snapshot.decisionScenario.state === "RETESTING"
            ? "WAIT_CLOSED_CONFIRMATION"
            : snapshot.decisionScenario.state === "CONFIRMED"
              ? "WAIT_REJECTION"
              : snapshot.decisionScenario.state === "FORMING"
                ? "WAIT_CLOSED_CONFIRMATION"
                : "WAIT_BREAK_RETEST",
      },
      expectedDestination: {
        zoneId: branch.targetX.id,
        zone: toPriceZone(branch.targetX.zone),
        description: "Mục tiêu dự kiến",
      },
      targets,
      invalidation: {
        zoneId: branch.invalidation.id,
        zone: invalidation,
        condition: snapshot.decisionScenario.invalidationReason ?? "Giá đóng cửa vượt mốc nên bỏ kịch bản",
      },
      confirmationCondition: branch.type === "ALTERNATIVE"
        ? `Chỉ xét sau khi kịch bản chính không còn đúng. ${branch.reason}`
        : snapshot.decisionScenario.trigger ?? branch.reason,
      setupQuality: { score: qualityScore, label: qualityLabel, isProbability: false },
      reachability: reachability(entry.mid, currentPrice, branch.type === "PRIMARY" ? snapshot.priceMap.obstacleCount ?? 0 : 0),
      reachedTargetZoneIds,
      supportingEvidenceIds: [...new Set(branch.checkpoint.members.map((member) => member.id))],
      contradictingEvidenceIds: [],
      chartObjectIds: branchChartObjectIds(branch, targets, snapshot),
      createdAtCloseTime: snapshot.decisionScenario.createdAtCloseTime ?? snapshot.asOfCloseTime,
    }];
  });
}
