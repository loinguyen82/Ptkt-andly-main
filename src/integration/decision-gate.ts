import { isActionableRoute, type FourTabAnalysisSnapshot, type LevelCluster } from "./four-tab-snapshot-v2";

export type DecisionGateCode =
  | "ACTIONABLE"
  | "WATCH"
  | "NO_TRADE_DATA"
  | "NO_TRADE_MTF"
  | "NO_TRADE_CONFLICT"
  | "NO_TRADE_ROUTE";

export interface DecisionGateResult {
  code: DecisionGateCode;
  actionable: boolean;
  reason: string;
}

function sameCluster(left: LevelCluster | undefined, right: LevelCluster | undefined): boolean {
  return Boolean(
    left
    && right
    && left.id === right.id
    && left.zone.low === right.zone.low
    && left.zone.high === right.zone.high,
  );
}

/**
 * Hard safety gate between the atomic analysis snapshot and execution-like UI
 * surfaces such as alerts. It never changes engine output; it only decides
 * whether the already-produced route is safe enough to expose as actionable.
 */
export function evaluateDecisionGate(snapshot: FourTabAnalysisSnapshot | null): DecisionGateResult {
  if (!snapshot) {
    return { code: "NO_TRADE_DATA", actionable: false, reason: "Chưa có snapshot phân tích hợp lệ." };
  }

  const coverage = snapshot.dataCoverage;
  if (
    !coverage
    || coverage.label === "THIẾU DỮ LIỆU"
    || !coverage.availableTimeframes.includes(snapshot.primaryTimeframe)
  ) {
    return { code: "NO_TRADE_DATA", actionable: false, reason: "Thiếu dữ liệu khung chính để ra quyết định." };
  }

  if (
    coverage.missingTimeframes.length > 0
    || coverage.mtfContext?.lowerTiming !== "AVAILABLE"
    || coverage.mtfContext?.higherRegime !== "AVAILABLE"
  ) {
    return { code: "NO_TRADE_MTF", actionable: false, reason: "MTF chưa đầy đủ hoặc đã bị hạ cấp vì dữ liệu stale." };
  }

  const scenario = snapshot.decisionScenario;
  const primary = scenario.branches?.find((branch) => branch.type === "PRIMARY");
  if (!primary || scenario.direction === "NEUTRAL" || primary.direction !== scenario.direction) {
    return { code: "NO_TRADE_ROUTE", actionable: false, reason: "Chưa có route chính cùng hướng với kịch bản." };
  }

  if (snapshot.directionStructure.direction !== scenario.direction) {
    return { code: "NO_TRADE_CONFLICT", actionable: false, reason: "Hướng kịch bản đang xung đột với cấu trúc chính." };
  }

  const routeMatchesSnapshot = sameCluster(primary.checkpoint, snapshot.priceMap.checkpoint)
    && sameCluster(primary.targetX, snapshot.priceMap.targetX)
    && sameCluster(primary.invalidation, snapshot.priceMap.invalidation)
    && sameCluster(primary.targetX, scenario.targetX)
    && sameCluster(primary.invalidation, scenario.invalidation);
  if (
    !routeMatchesSnapshot
    || !isActionableRoute(primary.direction, primary.checkpoint, primary.targetX, primary.invalidation)
  ) {
    return { code: "NO_TRADE_ROUTE", actionable: false, reason: "Entry, target hoặc invalidation chưa tạo thành route nhất quán." };
  }

  if (scenario.state === "INVALIDATED" || scenario.state === "NO_TRADE" || scenario.state === "WEAKENING") {
    return { code: "NO_TRADE_ROUTE", actionable: false, reason: "Kịch bản hiện không còn đủ điều kiện hành động." };
  }

  if (scenario.state !== "CONFIRMED" && scenario.state !== "RETESTING" && scenario.state !== "REACTION_CONFIRMED") {
    return { code: "WATCH", actionable: false, reason: "Route hợp lệ nhưng vẫn đang chờ xác nhận đóng nến." };
  }

  return { code: "ACTIONABLE", actionable: true, reason: "Dữ liệu MTF đầy đủ và route đã được xác nhận." };
}
