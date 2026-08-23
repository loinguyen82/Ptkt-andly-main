import { isActionableRoute, type FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

export type SmartChecklistStatus = "PASS" | "WAIT" | "BLOCK";
export type SmartChecklistImportance = "REQUIRED" | "SUPPORTING";
export type SmartChecklistOverall = "READY" | "WATCH" | "BLOCKED";

export interface SmartChecklistItem {
  id: "mtf" | "direction" | "route" | "confluence" | "participation" | "lifecycle" | "counter-trend";
  label: string;
  detail: string;
  status: SmartChecklistStatus;
  importance: SmartChecklistImportance;
}

export interface SmartChecklistResult {
  overall: SmartChecklistOverall;
  passed: number;
  total: number;
  items: readonly SmartChecklistItem[];
}

const actionableStates = new Set<FourTabAnalysisSnapshot["decisionScenario"]["state"]>([
  "CONFIRMED",
  "RETESTING",
  "REACTION_CONFIRMED",
]);
const terminalStates = new Set<FourTabAnalysisSnapshot["decisionScenario"]["state"]>([
  "INVALIDATED",
  "NO_TRADE",
]);

function mtfItem(snapshot: FourTabAnalysisSnapshot): SmartChecklistItem {
  const coverage = snapshot.dataCoverage;
  if (!coverage?.mtfContext) {
    return { id: "mtf", label: "Đủ dữ liệu đa khung", detail: "Chưa có trạng thái lower/higher timeframe.", status: "WAIT", importance: "REQUIRED" };
  }
  const complete = coverage.missingTimeframes.length === 0
    && coverage.mtfContext.lowerTiming === "AVAILABLE"
    && coverage.mtfContext.higherRegime === "AVAILABLE";
  return complete
    ? { id: "mtf", label: "Đủ dữ liệu đa khung", detail: "Lower timing và higher regime đều đã khóa theo nến đóng.", status: "PASS", importance: "REQUIRED" }
    : { id: "mtf", label: "Đủ dữ liệu đa khung", detail: `Còn thiếu: ${coverage.missingTimeframes.join(", ") || "lower/higher context"}.`, status: "BLOCK", importance: "REQUIRED" };
}

function directionItem(snapshot: FourTabAnalysisSnapshot): SmartChecklistItem {
  const structure = snapshot.directionStructure;
  if (structure.direction === "NEUTRAL") {
    return { id: "direction", label: "Cấu trúc có hướng", detail: "Bias vẫn trung tính.", status: "WAIT", importance: "REQUIRED" };
  }
  if (!structure.latestEvent) {
    return { id: "direction", label: "Cấu trúc có hướng", detail: "Có bias nhưng chưa có BOS/CHOCH đã xác nhận.", status: "WAIT", importance: "REQUIRED" };
  }
  return { id: "direction", label: "Cấu trúc có hướng", detail: `${structure.latestEvent === "BOS_CONFIRMED" ? "BOS" : "CHOCH"} đã xác nhận.`, status: "PASS", importance: "REQUIRED" };
}

function routeItem(snapshot: FourTabAnalysisSnapshot): SmartChecklistItem {
  const routeReady = isActionableRoute(
    snapshot.decisionScenario.direction,
    snapshot.priceMap.checkpoint,
    snapshot.priceMap.targetX,
    snapshot.priceMap.invalidation,
  );
  return routeReady
    ? { id: "route", label: "Entry / SL / TP có thứ tự hợp lệ", detail: "Checkpoint, invalidation và target đã đủ geometry.", status: "PASS", importance: "REQUIRED" }
    : { id: "route", label: "Entry / SL / TP có thứ tự hợp lệ", detail: "Route giá chưa đủ hoặc chưa đúng thứ tự theo hướng hiện tại.", status: "BLOCK", importance: "REQUIRED" };
}

function confluenceItem(snapshot: FourTabAnalysisSnapshot): SmartChecklistItem {
  const sourceCount = snapshot.priceMap.checkpoint?.independentSourceCount ?? 0;
  if (sourceCount >= 2) {
    return { id: "confluence", label: "Vùng vào có hợp lưu độc lập", detail: `${sourceCount} nguồn độc lập cùng hỗ trợ checkpoint.`, status: "PASS", importance: "SUPPORTING" };
  }
  if (sourceCount === 1) {
    return { id: "confluence", label: "Vùng vào có hợp lưu độc lập", detail: "Checkpoint mới có 1 nguồn độc lập; không cộng trùng cùng family.", status: "WAIT", importance: "SUPPORTING" };
  }
  return { id: "confluence", label: "Vùng vào có hợp lưu độc lập", detail: "Chưa có provenance hợp lưu cho checkpoint.", status: "BLOCK", importance: "SUPPORTING" };
}

function participationItem(snapshot: FourTabAnalysisSnapshot): SmartChecklistItem {
  const flow = snapshot.participationLiquidity;
  if (flow.partial) {
    return { id: "participation", label: "Dòng tiền đủ để tham khảo", detail: "Nguồn volume/liquidity đang thiếu một phần.", status: "WAIT", importance: "SUPPORTING" };
  }
  if (flow.label === "STRONG" || flow.label === "MODERATE") {
    return { id: "participation", label: "Dòng tiền đủ để tham khảo", detail: `Participation: ${flow.label}.`, status: "PASS", importance: "SUPPORTING" };
  }
  return { id: "participation", label: "Dòng tiền đủ để tham khảo", detail: `Participation: ${flow.label}.`, status: "WAIT", importance: "SUPPORTING" };
}

function lifecycleItem(snapshot: FourTabAnalysisSnapshot): SmartChecklistItem {
  const state = snapshot.decisionScenario.state;
  if (actionableStates.has(state)) {
    return { id: "lifecycle", label: "Kịch bản đã qua xác nhận", detail: `Lifecycle hiện tại: ${state}.`, status: "PASS", importance: "REQUIRED" };
  }
  if (terminalStates.has(state)) {
    return { id: "lifecycle", label: "Kịch bản đã qua xác nhận", detail: `Lifecycle hiện tại: ${state}.`, status: "BLOCK", importance: "REQUIRED" };
  }
  return { id: "lifecycle", label: "Kịch bản đã qua xác nhận", detail: `Lifecycle hiện tại: ${state}; tiếp tục theo dõi nến đóng.`, status: "WAIT", importance: "REQUIRED" };
}

function counterTrendItem(snapshot: FourTabAnalysisSnapshot): SmartChecklistItem {
  const mtf = snapshot.dataCoverage?.mtfContext;
  if (!mtf) {
    return { id: "counter-trend", label: "Không ngược higher regime", detail: "Chưa đủ higher-timeframe context.", status: "WAIT", importance: "SUPPORTING" };
  }
  return mtf.counterTrend
    ? { id: "counter-trend", label: "Không ngược higher regime", detail: "Primary thesis đang ngược higher regime.", status: "BLOCK", importance: "SUPPORTING" }
    : { id: "counter-trend", label: "Không ngược higher regime", detail: "Primary thesis không xung đột higher regime.", status: "PASS", importance: "SUPPORTING" };
}

/**
 * TrendSpider-style at-a-glance checklist built only from the already-resolved
 * four-tab snapshot. It is presentation-only: this function never changes the
 * decision gate, engine weights, confidence, or scenario lifecycle.
 */
export function buildSmartChecklist(snapshot: FourTabAnalysisSnapshot): SmartChecklistResult {
  const items = [
    mtfItem(snapshot),
    directionItem(snapshot),
    routeItem(snapshot),
    confluenceItem(snapshot),
    participationItem(snapshot),
    lifecycleItem(snapshot),
    counterTrendItem(snapshot),
  ] as const;
  const required = items.filter((item) => item.importance === "REQUIRED");
  const overall: SmartChecklistOverall = required.some((item) => item.status === "BLOCK")
    ? "BLOCKED"
    : required.every((item) => item.status === "PASS")
      ? "READY"
      : "WATCH";
  return {
    overall,
    passed: items.filter((item) => item.status === "PASS").length,
    total: items.length,
    items,
  };
}
