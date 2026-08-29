import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Check, ChevronDown, KeyRound, Loader2, Send, Sparkles } from "lucide-react";
import ApiKeyDialog from "@/components/ApiKeyDialog";
import { adaptFourTabSnapshot } from "@/sidekick/integration-adapter";
import { buildChartOperations } from "@/sidekick/chart-presentation";
import { selectCandidate } from "@/sidekick/candidate-selector";
import { buildMarketIdentity, buildPricePathProjection, deterministicDecision } from "@/sidekick/price-path";
import { detectReactionZoneIntent, formatReactionZoneFacts, selectReactionZone } from "@/sidekick/reaction-zone";
import { enrichWorkspaceWithBoundaryLifecycles } from "@/sidekick/boundary-lifecycle-context";
import { DEFAULT_SIDEKICK_MODEL, isSidekickModelId, sidekickModelOption, type SidekickModelId } from "@/sidekick/model-catalog";
import { loadSidekickCloudState, saveSidekickCloudState } from "@/backend/sidekickStateRepository";
import { createPersistentAlert } from "@/backend/alertsRepository";
import {
  SIDEKICK_CHAT_MAX_ASSISTANT_CHARACTERS,
  SIDEKICK_CHAT_MAX_TOTAL_CHARACTERS,
  SIDEKICK_CHAT_MAX_TURNS,
  SIDEKICK_CHAT_MAX_USER_CHARACTERS,
} from "@/sidekick/config";
import {
  isSidekickChatApiResponse,
  postSidekickApi,
  SidekickApiError,
  SIDEKICK_ANALYZE_PATH,
  SIDEKICK_CHAT_PATH,
} from "@/sidekick/api-client";
import type { SidekickChatTurn } from "@/sidekick/provider";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { SidekickWorkspaceContext } from "@/sidekick/workspace-context";
import { createSidekickAiRun, decideSidekickAiAction, SidekickAiApiError, streamSidekickAiRun } from "@/sidekick-platform/client";
import { SIDEKICK_PLATFORM_VERSION, type SidekickActionPreview, type SidekickStructuredResponse, type SidekickWorkspaceContextRef } from "@/sidekick-platform";
import type { AlertRule } from "@/sidekick-platform/dsl";
import type {
  EntryProjectionCandidate,
  PricePathStepProgress,
  SidekickAnalyzeResponse,
  SidekickChartOperation,
  SidekickPricePathProjection,
  SidekickReactionLevel,
  SidekickRouteLifecycleState,
  SidekickTask,
} from "@/sidekick/types";

interface Props {
  snapshot: FourTabAnalysisSnapshot | null;
  currentPrice: number;
  workspaceContext?: SidekickWorkspaceContext | null;
  reactionLevels?: readonly SidekickReactionLevel[];
  pricePrecision?: number;
  presentationMode?: "HIGHLIGHT" | "TEXT_ONLY";
  onChartOperations?: (operations: ReturnType<typeof buildChartOperations>) => void;
  providerKey?: string;
  onProviderKeyChange?: (key: string) => void;
  model?: SidekickModelId;
  onModelChange?: (model: SidekickModelId) => void;
  showConnectionControl?: boolean;
  onOpenScanner?: (timeframe?: string) => void;
}

interface PendingRequest {
  task: SidekickTask;
  question?: string;
}

interface SidekickChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  source?: "AI" | "ENGINE";
  model?: SidekickModelId;
  streaming?: boolean;
  reasoningObserved?: boolean;
  action?: SidekickActionPreview;
  actionRunId?: string;
  actionStatus?: "PENDING" | "CONFIRMED" | "REJECTED" | "EXPIRED";
  levels?: readonly { type: "SUPPORT" | "RESISTANCE" | "ENTRY" | "TARGET" | "INVALIDATION"; low: number; high: number; label?: string }[];
  scanner?: SidekickStructuredResponse["scanner"];
  createdAt?: number;
}

function chartOperationFromAiAction(action: SidekickActionPreview): SidekickChartOperation | null {
  if (action.type !== "SHOW_LEVEL" && action.type !== "SHOW_ZONE") return null;
  const low = typeof action.payload.low === "number" ? action.payload.low : undefined;
  const high = typeof action.payload.high === "number" ? action.payload.high : low;
  if (low === undefined || high === undefined || !Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high < low) return null;
  const levelType = typeof action.payload.levelType === "string" ? action.payload.levelType : "RESISTANCE";
  const role: "ENTRY" | "TARGET" | "INVALIDATION" | "DESTINATION" = levelType === "INVALIDATION" ? "INVALIDATION" : levelType === "SUPPORT" ? "ENTRY" : "TARGET";
  const label = typeof action.payload.label === "string" && action.payload.label.trim() ? action.payload.label : "Chart Copilot";
  return { type: "FOCUS_ZONE", zoneId: `ai:${action.id}`, role, zone: { low, high, mid: (low + high) / 2 }, label };
}

const SIDEKICK_CHAT_TURN_LIMITS = {
  user: SIDEKICK_CHAT_MAX_USER_CHARACTERS,
  assistant: SIDEKICK_CHAT_MAX_ASSISTANT_CHARACTERS,
} as const;

function buildConversationTurns(
  messages: readonly SidekickChatMessage[],
  latestQuestion: string,
): SidekickChatTurn[] {
  const normalizedQuestion = latestQuestion.trim();
  const available: SidekickChatTurn[] = messages
    .filter((message) => !message.streaming && message.content.trim())
    .map((message) => ({
      role: message.role,
      content: message.content.trim().slice(0, SIDEKICK_CHAT_TURN_LIMITS[message.role]),
    }));
  const latest = available.at(-1);
  if (latest?.role !== "user" || latest.content !== normalizedQuestion) {
    available.push({ role: "user", content: normalizedQuestion.slice(0, SIDEKICK_CHAT_TURN_LIMITS.user) });
  }

  const reversed: SidekickChatTurn[] = [];
  let expectedRole: SidekickChatTurn["role"] = "user";
  for (let index = available.length - 1; index >= 0 && reversed.length < SIDEKICK_CHAT_MAX_TURNS; index -= 1) {
    const turn = available[index];
    if (turn.role !== expectedRole) continue;
    reversed.push(turn);
    expectedRole = expectedRole === "user" ? "assistant" : "user";
  }

  let result = reversed.reverse();
  if (result[0]?.role === "assistant") result = result.slice(1);
  let totalCharacters = result.reduce((total, turn) => total + turn.content.length, 0);
  while (result.length > 1 && totalCharacters > SIDEKICK_CHAT_MAX_TOTAL_CHARACTERS) {
    const removed = result.slice(0, 2);
    result = result.slice(2);
    totalCharacters -= removed.reduce((total, turn) => total + turn.content.length, 0);
  }
  return result.length > 0
    ? result
    : [{ role: "user", content: normalizedQuestion.slice(0, SIDEKICK_CHAT_TURN_LIMITS.user) }];
}

function toSidekickAiContext(workspace: SidekickWorkspaceContext): SidekickWorkspaceContextRef {
  const symbol = workspace.market.symbol.replace(/[^A-Za-z0-9_]/gu, "").toUpperCase();
  const derivedIndicators: { type: string; period?: number; enabled: boolean }[] = [
    ...(workspace.indicators?.rsi14 === undefined ? [] : [{ type: "RSI", period: 14, enabled: true }]),
    ...(workspace.indicators?.macd === undefined ? [] : [{ type: "MACD", enabled: true }]),
    ...(workspace.indicators?.ichimoku === undefined ? [] : [{ type: "ICHIMOKU", enabled: true }]),
  ];
  const chartUi = workspace.ui?.chart;
  const indicators = chartUi?.indicators?.length ? chartUi.indicators.map((indicator) => ({ ...indicator, enabled: indicator.enabled !== false })) : derivedIndicators;
  return {
    workspaceId: "spidertrend-default",
    conversationScope: "CHART",
    marketContext: workspace,
    selectedSymbol: symbol,
    selectedTimeframe: workspace.market.timeframe,
    ...(workspace.ui?.watchlistIds?.length ? { watchlistIds: workspace.ui.watchlistIds } : {}),
    ...(workspace.ui?.activeTab ? { activeTab: workspace.ui.activeTab as SidekickWorkspaceContextRef["activeTab"] } : {}),
    ...(workspace.engine ? { engineSnapshot: {
      ...(workspace.engine.direction ? { direction: workspace.engine.direction } : {}),
      ...(workspace.engine.scenarioState ? { scenarioState: workspace.engine.scenarioState } : {}),
      ...(workspace.engine.scenarioDirection ? { scenarioDirection: workspace.engine.scenarioDirection } : {}),
      ...(workspace.engine.confidence ? { confidence: workspace.engine.confidence } : {}),
    } } : {}),
    chartContext: {
      chartId: workspace.contextId,
      symbol,
      timeframe: workspace.market.timeframe,
      exchange: "BINANCE",
      ...(chartUi?.visibleRange ? { visibleRange: chartUi.visibleRange } : {}),
      indicators,
      drawings: chartUi?.drawings ?? [],
    },
    activeTab: workspace.ui?.activeTab as SidekickWorkspaceContextRef["activeTab"] ?? "MARKET",
  };
}

function useSidekickViewport(): "MOBILE" | "DESKTOP" {
  const query = "(max-width: 639px)";
  const read = () => typeof window.matchMedia === "function" && !window.matchMedia(query).matches
    ? "DESKTOP" as const
    : "MOBILE" as const;
  const [viewport, setViewport] = useState<"MOBILE" | "DESKTOP">(read);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const update = () => setViewport(media.matches ? "MOBILE" : "DESKTOP");
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return viewport;
}

const actions: readonly {
  task: SidekickTask;
  label: string;
  icon: typeof ArrowUpRight;
}[] = [
  { task: "BEST_LONG", label: "Canh mua", icon: ArrowUpRight },
  { task: "BEST_SHORT", label: "Canh bán", icon: ArrowDownRight },
  { task: "PROJECT_PATH", label: "Đường giá", icon: Sparkles },
  ];

const qualityLabels: Record<EntryProjectionCandidate["setupQuality"]["label"], string> = {
  "YẾU": "Chưa rõ ràng",
  "TRUNG_BÌNH": "Cần chờ thêm",
  "KHÁ": "Khá rõ",
  "TỐT": "Rõ ràng",
  "RẤT_TỐT": "Rất rõ ràng",
};

const stateLabels: Record<EntryProjectionCandidate["state"], string> = {
  PROJECTED: "Đang theo dõi, chưa cần vội",
  ACTIVE: "Kịch bản vẫn còn hiệu lực",
  APPROACHING: "Giá đang tiến gần vùng đáng chú ý",
  TOUCHED: "Giá vừa chạm vùng đáng chú ý",
  FILLED: "Giá đã đi vào vùng theo dõi",
  BREAK_CONFIRMED: "Giá đã vượt vùng, đang chờ quay lại kiểm tra",
  REACTION_FORMING: "Đang có phản ứng nhưng chưa xác nhận",
  REACTION_CONFIRMED: "Phản ứng đã được xác nhận",
  TARGET_X_REACHED: "Giá đã chạm mục tiêu đầu tiên",
  TARGET_Y_REACHED: "Giá đã chạm mục tiêu tiếp theo",
  FAILED: "Kịch bản này không còn đúng",
  EXPIRED: "Kịch bản đã hết hạn",
  CANCELLED: "Kịch bản đã được hủy",
};

const progressLabels: Record<PricePathStepProgress, string> = {
  DONE: "Đã đi qua",
  CURRENT: "Bước đang chờ",
  NEXT: "Bước tiếp theo",
  LATER: "Bước sau đó",
};

const progressBadgeLabels: Record<PricePathStepProgress, string> = {
  DONE: "Đã xong",
  CURRENT: "Bây giờ",
  NEXT: "Kế tiếp",
  LATER: "Sau đó",
};

const quickQuestions = [
  "Entry tối ưu đang ở vùng nào?",
  "Vùng chạm nào có phản ứng rút râu mạnh nhất?",
  "Tôi cần chờ điều gì tiếp theo?",
  "Khi nào nên bỏ kịch bản này?",
  "Mục tiêu gần nhất cần lưu ý là gì?",
] as const;

const DEFAULT_EXPLANATION_QUESTION = "Hãy giải thích ngắn đường giá hiện tại và bước cần chờ tiếp theo.";

function decisionBrief(candidate: EntryProjectionCandidate, projection: SidekickPricePathProjection) {
  const decision = deterministicDecision(candidate, projection);
  const currentStep = projection.steps.find((step) => step.progress === "CURRENT");
  if (projection.status === "FAILED") {
    return {
      label: "Dừng kịch bản",
      title: "Không tiếp tục theo lộ trình này",
      instruction: projection.failure.instruction,
      zone: projection.failure.zone,
      tone: "DANGER" as const,
    };
  }
  if (projection.status === "UNAVAILABLE") {
    return {
      label: "Chờ dữ liệu",
      title: "Chưa đủ dữ liệu để quyết định",
      instruction: "Sidekick sẽ tự dựng lại lộ trình khi có giá và các vùng hợp lệ.",
      zone: undefined,
      tone: "NEUTRAL" as const,
    };
  }
  if (projection.status === "MANAGING") {
    return {
      label: "Quản lý vị thế",
      title: currentStep?.title ?? "Không mở đuổi theo giá",
      instruction: currentStep?.instruction ?? "Các mục tiêu đã đi qua; ưu tiên bảo vệ kết quả thay vì mở thêm vị thế.",
      zone: currentStep?.zone,
      tone: "CONFIRMED" as const,
    };
  }
  if (decision === "LONG" || decision === "SHORT") {
    return {
      label: "Đã xác nhận",
      title: decision === "LONG" ? "Chỉ cân nhắc canh mua" : "Chỉ cân nhắc canh bán",
      instruction: currentStep?.instruction ?? "Theo dõi mục tiêu gần và luôn giữ mốc dừng kịch bản.",
      zone: currentStep?.zone,
      tone: "CONFIRMED" as const,
    };
  }
  return {
    label: candidate.scenarioType === "ALTERNATIVE" ? "Kịch bản dự phòng" : "Nên chờ",
    title: currentStep?.title ?? "Chờ bước xác nhận tiếp theo",
    instruction: currentStep?.instruction ?? projection.summary,
    zone: currentStep?.zone,
    tone: "WAIT" as const,
  };
}

function formatPrice(value: number, pricePrecision?: number): string {
  const inferredPrecision = Math.abs(value) >= 1_000 ? 2 : Math.abs(value) >= 1 ? 4 : 8;
  const maximumFractionDigits = Number.isInteger(pricePrecision)
    ? Math.max(0, Math.min(8, pricePrecision!))
    : inferredPrecision;
  return value.toLocaleString("en-US", { maximumFractionDigits });
}

function formatZone(zone: { low: number; high: number }, pricePrecision?: number): string {
  return zone.low === zone.high
    ? formatPrice(zone.low, pricePrecision)
    : `${formatPrice(zone.low, pricePrecision)} – ${formatPrice(zone.high, pricePrecision)}`;
}

function immediateEngineReply(
  question: string,
  candidate: EntryProjectionCandidate | null | undefined,
  projection: SidekickPricePathProjection | null,
  reactionLevels: readonly SidekickReactionLevel[],
  pricePrecision?: number,
): string {
  const reactionIntent = detectReactionZoneIntent(question);
  if (reactionIntent) {
    const selection = selectReactionZone(reactionLevels, reactionIntent, {
      preferredSide: candidate?.side,
      preferredTimeframe: candidate?.chartTimeframe,
    });
    if (!selection) {
      return "Engine chưa có mốc chạm/rút râu đạt chuẩn cho hướng hoặc khung bạn hỏi; Sidekick sẽ không lấy vùng break–retest để thay thế.";
    }
    return `Mốc phản ứng engine chọn lúc này: ${formatReactionZoneFacts(selection.level, pricePrecision)}. Đây là xếp hạng từ phản ứng đã xác nhận, không phải cam kết giá sẽ bật.`;
  }
  if (!candidate || !projection) {
    return "Mình đã nhận câu hỏi. Hiện engine chưa có vùng đủ rõ; Sidekick đang kiểm tra lại trước khi trả lời.";
  }
  if (projection.status === "FAILED") {
    return `Kịch bản này đã dừng vì mốc bảo vệ ${formatZone(candidate.invalidation.zone, pricePrecision)} không còn giữ được. Sidekick đang xác nhận rằng chưa có entry hợp lệ.`;
  }
  const normalized = question.toLocaleLowerCase("vi-VN");
  if (/entry|vào lệnh|điểm vào|vùng vào|canh mua|canh bán/.test(normalized)) {
    return `Engine đang theo dõi vùng ${formatZone(candidate.executableEntry.entryZone, pricePrecision)}. Sidekick đang kiểm tra thêm điều kiện xác nhận và mốc dừng.`;
  }
  if (/mốc dừng|dừng|bỏ kịch bản|vô hiệu|cắt lỗ/.test(normalized)) {
    return `Mốc bảo vệ hiện tại là ${formatZone(candidate.invalidation.zone, pricePrecision)}. Sidekick đang đối chiếu điều kiện khiến kịch bản không còn đúng.`;
  }
  if (/mục tiêu|target|chốt|đích/.test(normalized)) {
    const target = candidate.targets[0]?.zone ?? candidate.expectedDestination.zone;
    return `Đích gần đang được đánh dấu tại ${formatZone(target, pricePrecision)}. Sidekick đang kiểm tra các bước cần hoàn tất trước khi theo dõi vùng này.`;
  }
  const currentStep = projection.steps.find((step) => step.progress === "CURRENT") ?? projection.steps[0];
  return currentStep
    ? `Bước đang chờ là “${currentStep.title}” tại ${formatZone(currentStep.zone, pricePrecision)}. Sidekick đang viết câu trả lời ngắn gọn hơn.`
    : "Mình đã nhận câu hỏi và đang đối chiếu với dữ liệu engine hiện tại.";
}

function friendlyRequestError(code: string | undefined, status: number): string {
  if (code === "SIDEKICK_PROVIDER_NOT_CONFIGURED") return "Sidekick chưa được kết nối. Hãy thêm API key rồi thử lại.";
  if (code === "INVALID_PROVIDER_KEY") return "API key chưa đúng. Hãy mở phần kết nối và kiểm tra lại.";
  if (code === "SNAPSHOT_NOT_AVAILABLE") return "Dữ liệu vừa thay đổi. Hãy chờ vài giây rồi hỏi lại.";
  if (code === "NO_VALID_SETUP") return "Hiện chưa có kịch bản đủ rõ để Sidekick phân tích.";
  if (code === "SIDEKICK_RATE_LIMITED") return "Bạn đang hỏi quá nhanh. Hãy chờ khoảng một phút rồi thử lại.";
  if (code === "SIDEKICK_PROVIDER_TIMEOUT") return "VietAPI phản hồi quá chậm. Hãy thử lại sau một chút.";
  if (code === "SIDEKICK_MODEL_UNAVAILABLE") return "Model đang chọn tạm thời lỗi tuyến upstream. Câu trả lời từ engine vẫn được giữ lại; bạn có thể đổi model rồi thử lại.";
  if (code === "SIDEKICK_API_UNAVAILABLE") return "Không kết nối được API Sidekick cùng origin. Hãy tải lại trang rồi thử lại.";
  if (code === "INSECURE_PROVIDER_KEY_TRANSPORT") return "Chỉ có thể gửi API key qua HTTPS hoặc localhost.";
  if (code === "INVALID_REQUEST" || code === "INVALID_JSON" || code === "QUESTION_TOO_LONG") {
    return "Yêu cầu Sidekick chưa hợp lệ hoặc lịch sử hội thoại chưa đồng bộ. Hãy gửi lại câu hỏi.";
  }
  if (code === "AI_API_UNAVAILABLE" || code === "AI_STREAM_UNAVAILABLE") return "Không kết nối được luồng AI. Hãy tải lại trang rồi thử lại.";
  if (code === "AI_ACTION_UNAVAILABLE") return "Không gửi được quyết định thao tác. Hãy thử lại khi mạng ổn định.";
  if (code === "AI_ACTION_NOT_FOUND") return "Thao tác xem trước không còn tồn tại. Hãy gửi lại yêu cầu để tạo preview mới.";
  if (code === "AI_ACTION_FORBIDDEN") return "Thao tác này thuộc phiên khác hoặc phiên đăng nhập đã thay đổi.";
  if (code === "INVALID_ACTION_DECISION") return "Quyết định thao tác không hợp lệ.";
  if (code === "AUTH_REQUIRED" || code === "AUTH_INVALID") return "Phiên đăng nhập Supabase đã hết. Hãy tải lại trang để app tự đăng nhập lại.";
  if (code === "MARKET_CONTEXT_REQUIRED" || code === "MARKET_DATA_UNAVAILABLE" || code === "MARKET_DATA_INSUFFICIENT") return "Chưa lấy đủ dữ liệu Binance Futures cho symbol/khung đang xem.";
  if (code === "PROVIDER_UNAVAILABLE" || code === "SIDEKICK_AI_FAILED" || code === "AI_RUN_FAILED") return "VietAPI hoặc luồng AI đang bận. Hãy thử lại sau một chút; key không bị gửi lại ra trình duyệt.";
  if (status === 401 || status === 403) return "API key không được chấp nhận. Hãy kiểm tra lại key.";
  if (status >= 500) return "Sidekick đang bận hoặc chưa kết nối được. Hãy thử lại sau một chút.";
  return code || `Không thể nhận câu trả lời từ Sidekick (${status}).`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function hasRenderableNarrative(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const requiredText = [
    "headline",
    "opening",
    "scenario",
    "expectedPath",
    "entry",
    "confirmation",
    "invalidation",
    "quality",
    "finalConclusion",
  ];

  return requiredText.every((key) => typeof value[key] === "string")
    && hasStringArray(value.reasons)
    && hasStringArray(value.contradictions)
    && hasStringArray(value.pathSteps)
    && hasStringArray(value.targets);
}

function normalizeMetaQuestion(question: string): string {
  return question
    .normalize("NFD")
    .replace(/\u0111/gu, "d")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/đ/gu, "d")
    .toLocaleLowerCase("vi-VN")
    .replace(/[^a-z0-9\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function sidekickMetaReply(question: string): string | null {
  const normalized = normalizeMetaQuestion(question);
  if (/^(?:ban|may|sidekick) la ai$|^who are you$|^sidekick la gi$/u.test(normalized)) {
    return "Mình là Sidekick của SpiderTrade — trợ lý đọc dữ liệu và giải thích các kịch bản giao dịch từ engine của ứng dụng. Mình giúp bạn hiểu xu hướng, vùng giá, điều kiện xác nhận và rủi ro; mình không tự đặt lệnh và không cam kết lợi nhuận.";
  }
  if (/^(?:ban|sidekick) (?:lam duoc gi|co the lam gi|giup duoc gi)$|^what can you do$/u.test(normalized)) {
    return "Mình có thể giải thích xu hướng, vùng canh mua/bán, đường giá dự kiến, điều kiện xác nhận và điểm làm kịch bản mất hiệu lực dựa trên dữ liệu engine hiện tại. Mình không tự đặt lệnh hoặc thay bạn quyết định rủi ro.";
  }
  return null;
}
function isAnalyzeResponse(value: unknown): value is SidekickAnalyzeResponse {
  if (!isRecord(value)) return false;
  const validStatus = value.status === "SUCCESS"
    || value.status === "FALLBACK"
    || value.status === "STALE"
    || value.status === "NO_VALID_SETUP"
    || value.status === "ERROR";
  if (
    typeof value.requestId !== "string"
    || typeof value.snapshotId !== "string"
    || typeof value.marketFingerprint !== "string"
    || (value.projectionId !== undefined && typeof value.projectionId !== "string")
    || !isSidekickModelId(value.model)
    || !validStatus
    || !isRecord(value.facts)
    || !Array.isArray(value.chartOperations)
    || !hasStringArray(value.warnings)
  ) return false;
  return (value.status !== "SUCCESS" && value.status !== "FALLBACK")
    || hasRenderableNarrative(value.renderedNarrative);
}

export default function SidekickPanel({ snapshot, currentPrice, workspaceContext = null, reactionLevels = [], pricePrecision, presentationMode = "HIGHLIGHT", onChartOperations, onOpenScanner, providerKey: controlledProviderKey, onProviderKeyChange, model = DEFAULT_SIDEKICK_MODEL, onModelChange, showConnectionControl = true }: Props) {
  const viewport = useSidekickViewport();
  const modelOption = sidekickModelOption(model);
  const liveReactionLevels = useMemo<readonly SidekickReactionLevel[]>(() => reactionLevels
    .filter((level) => level.side === "LONG" ? level.price < currentPrice : level.price > currentPrice)
    .map((level) => ({
      ...level,
      distancePercent: Math.abs(level.price - currentPrice) / currentPrice * 100,
    })), [currentPrice, reactionLevels]);
  const candidates = useMemo(() => snapshot ? adaptFourTabSnapshot(snapshot, currentPrice) : [], [currentPrice, snapshot]);
  const [task, setTask] = useState<SidekickTask>("PROJECT_PATH");
  const [routeExpanded, setRouteExpanded] = useState(false);
  const routeLifecycleRef = useRef<SidekickRouteLifecycleState | undefined>(undefined);
  const selected = useMemo(
    () => selectCandidate(candidates, task, currentPrice),
    [candidates, currentPrice, task],
  );
  const projection = useMemo(
    () => selected ? buildPricePathProjection(selected, currentPrice, routeLifecycleRef.current) : null,
    [currentPrice, selected],
  );
  const brief = selected && projection ? decisionBrief(selected, projection) : null;
  const indexedPathSteps = projection?.steps.map((step, index) => ({ step, index })) ?? [];
  const currentPathStepIndex = projection?.steps.findIndex((step) => step.progress === "CURRENT") ?? -1;
  const currentPathStepNumber = projection
    ? currentPathStepIndex >= 0
      ? currentPathStepIndex + 1
      : projection.progress.total
    : 0;
  const currentPathStepLabel = !projection || projection.progress.total === 0
    ? "Chưa có"
    : projection.status === "FAILED"
      ? "Đã dừng"
      : `${currentPathStepNumber}/${projection.progress.total}`;
  const compactPathStart = currentPathStepIndex >= 0
    ? currentPathStepIndex
    : projection?.progress.completed === projection?.progress.total
      ? Math.max(0, indexedPathSteps.length - 2)
      : 0;
  const visiblePathSteps = routeExpanded
    ? indexedPathSteps
    : indexedPathSteps.slice(compactPathStart, compactPathStart + 2);
  const nearestTargetStep = projection?.steps.find((step) => step.role === "TARGET");
  const nearestRewardRisk = selected?.targets.find((target) => target.zoneId === nearestTargetStep?.zoneId)?.rewardRisk;
  const market = useMemo(() => snapshot ? buildMarketIdentity(snapshot) : null, [snapshot]);
  // AI-first conversations are chart-scoped by symbol/timeframe, not by the
  // latest closed candle. This keeps the conversation alive while the live
  // chart refreshes; legacy engine-only callers retain their snapshot key.
  const marketFingerprint = market?.fingerprint ?? (workspaceContext
    ? `workspace:${workspaceContext.market.symbol.replace(/[^A-Za-z0-9_]/gu, "").toUpperCase()}:${workspaceContext.market.timeframe}`
    : null);
  const projectionId = projection?.projectionId ?? null;
  const routeId = projection?.routeId ?? null;
  const reactionFingerprint = useMemo(() => liveReactionLevels.map((level) => [
    level.id,
    level.price,
    level.strengthScore,
    level.touches,
    level.confirmedReactions,
    level.asOfCloseTime,
  ].join(":")).join("|"), [liveReactionLevels]);

  const [response, setResponse] = useState<SidekickAnalyzeResponse | null>(null);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingElapsed, setLoadingElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<SidekickChatMessage[]>([]);
  const [assistantNotice, setAssistantNotice] = useState<string | null>(null);
  const [localProviderKey, setLocalProviderKey] = useState("");
  const providerKey = controlledProviderKey ?? localProviderKey;
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [pendingRequest, setPendingRequest] = useState<PendingRequest | null>(null);

  const updateProviderKey = (key: string) => {
    setLocalProviderKey(key);
    onProviderKeyChange?.(key);
  };

  const snapshotIdRef = useRef(snapshot?.snapshotId ?? workspaceContext?.contextId ?? null);
  const marketFingerprintRef = useRef<string | null>(marketFingerprint);
  const projectionIdRef = useRef<string | null>(projectionId);
  const routeIdRef = useRef<string | null>(routeId);
  const presentationModeRef = useRef(presentationMode);
  const viewportRef = useRef(viewport);
  const modelRef = useRef(model);
  const selectedRef = useRef(selected);
  const projectionRef = useRef(projection);
  const reactionLevelsRef = useRef(liveReactionLevels);
  const reactionFingerprintRef = useRef(reactionFingerprint);
  const requestGenerationRef = useRef(0);
  const requestControllerRef = useRef<AbortController | null>(null);
  // AI-first requests are grounded to the chart context captured at send
  // time. Live price movement must not abort them just because the rendered
  // route or a nearby reaction level changed while the provider is reading.
  const aiFirstRequestRef = useRef(false);
  const chatMessagesRef = useRef<SidekickChatMessage[]>([]);
  const chatSequenceRef = useRef(0);
  const cloudLoadRef = useRef<string | null>(null);
  const cloudReadyRef = useRef<string | null>(null);
  const pendingActionIdsRef = useRef(new Set<string>());
  const questionInputRef = useRef<HTMLInputElement | null>(null);
  const conversationRef = useRef<HTMLElement | null>(null);
  snapshotIdRef.current = snapshot?.snapshotId ?? workspaceContext?.contextId ?? null;
  marketFingerprintRef.current = marketFingerprint;
  projectionIdRef.current = projectionId;
  routeIdRef.current = routeId;
  presentationModeRef.current = presentationMode;
  viewportRef.current = viewport;
  modelRef.current = model;
  selectedRef.current = selected;
  projectionRef.current = projection;
  reactionLevelsRef.current = liveReactionLevels;
  reactionFingerprintRef.current = reactionFingerprint;
  chatMessagesRef.current = chatMessages;

  useEffect(() => {
    if (projection) routeLifecycleRef.current = projection.lifecycle;
  }, [projection]);

  useEffect(() => {
    setRouteExpanded(false);
  }, [projection?.routeId]);

  const conversationResetKey = workspaceContext !== null
    ? marketFingerprint
    : `${marketFingerprint ?? "none"}:${projectionId ?? "none"}:${reactionFingerprint}:${routeId ?? "none"}:${task}`;

  useEffect(() => {
    requestGenerationRef.current += 1;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    aiFirstRequestRef.current = false;
    setResponse(null);
    setError(null);
    setLoading(false);
    setChatMessages([]);
    chatMessagesRef.current = [];
    setAssistantNotice(null);
    setPendingRequest(null);

  }, [conversationResetKey]);

  useEffect(() => {
    if (!marketFingerprint || cloudLoadRef.current === marketFingerprint) return;
    cloudLoadRef.current = marketFingerprint;
    let cancelled = false;
    void loadSidekickCloudState(marketFingerprint).then((state) => {
      if (cancelled || marketFingerprintRef.current !== marketFingerprint) return;
      if (state?.messages.length && chatMessagesRef.current.length === 0) {
        const restored = state.messages.map((message) => ({ ...message, streaming: false }));
        chatMessagesRef.current = restored;
        setChatMessages(restored);
      }
      if (state && state.model !== modelRef.current) onModelChange?.(state.model);
    }).catch(() => undefined).finally(() => {
      if (!cancelled && marketFingerprintRef.current === marketFingerprint) cloudReadyRef.current = marketFingerprint;
    });
    return () => { cancelled = true; };
  }, [marketFingerprint, onModelChange]);

  useEffect(() => {
    if (!marketFingerprint || cloudReadyRef.current !== marketFingerprint) return;
    const messages = chatMessages
      .filter((message) => !message.streaming && message.content.trim())
      .map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        source: message.source,
        model: message.model,
        createdAt: message.createdAt ?? Date.now(),
      }));
    const timer = window.setTimeout(() => {
      void saveSidekickCloudState({ marketFingerprint, model, messages }).catch(() => undefined);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [chatMessages, marketFingerprint, model]);

  useEffect(() => {
    if (!loading) {
      setLoadingElapsed(0);
      return;
    }
    const startedAt = Date.now();
    const update = () => setLoadingElapsed(Math.floor((Date.now() - startedAt) / 1_000));
    update();
    const interval = window.setInterval(update, 1_000);
    return () => window.clearInterval(interval);
  }, [loading]);

  useEffect(() => {
    if (chatMessages.length === 0 && !assistantNotice) return;
    requestAnimationFrame(() => conversationRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }));
  }, [assistantNotice, chatMessages.length, loading, response?.requestId]);

  useEffect(() => {
    const activeCandidate = selectedRef.current;
    const activeProjection = projectionRef.current;
    onChartOperations?.(activeCandidate && activeProjection
      ? buildChartOperations(activeCandidate, { viewport, presentationMode, projection: activeProjection })
      : [{ type: "CLEAR_SIDEKICK_SCOPE" }]);
  }, [marketFingerprint, onChartOperations, presentationMode, projectionId, task, viewport]);

  useEffect(() => {
    if (aiFirstRequestRef.current) return;
    const activeController = requestControllerRef.current;
    if (!activeController) return;
    requestGenerationRef.current += 1;
    activeController.abort();
    requestControllerRef.current = null;
    const updated = chatMessagesRef.current.map((message) => message.streaming
      ? { ...message, streaming: false, source: "ENGINE" as const }
      : message);
    chatMessagesRef.current = updated;
    setChatMessages(updated);
    setLoading(false);
    setError(null);
    setAssistantNotice("Đã dừng câu trả lời đang chạy vì chế độ hiển thị vừa thay đổi. Bạn có thể gửi lại câu hỏi.");
  }, [presentationMode, viewport]);

  useEffect(() => () => {
    requestGenerationRef.current += 1;
    requestControllerRef.current?.abort();
    onChartOperations?.([{ type: "CLEAR_SIDEKICK_SCOPE" }]);
  }, [onChartOperations]);

  const nextChatMessageId = (role: SidekickChatMessage["role"]) => {
    chatSequenceRef.current += 1;
    return `${role}-${Date.now()}-${chatSequenceRef.current}`;
  };

  const run = async (nextTask: SidekickTask, customQuestion?: string, keyOverride?: string, reuseLatestQuestion = false) => {
    if (!snapshotIdRef.current) {
      setError("Chưa có dữ liệu chart khả dụng. Hãy chờ giá và nến tải xong rồi hỏi lại.");
      return;
    }
    const normalizedQuestion = customQuestion?.trim();
    if (normalizedQuestion && !reuseLatestQuestion) {
      const userMessage: SidekickChatMessage = {
        id: nextChatMessageId("user"),
        role: "user",
        content: normalizedQuestion,
        createdAt: Date.now(),
      };
      const nextMessages = [...chatMessagesRef.current, userMessage];
      chatMessagesRef.current = nextMessages;
      setChatMessages(nextMessages);
      setQuestion("");
      setResponse(null);
      setAssistantNotice(null);
    }
    const activeKey = (keyOverride ?? providerKey).trim();

    const requestSnapshotId = snapshotIdRef.current;
    const requestMarketFingerprint = marketFingerprintRef.current;
    const requestProjectionId = projectionIdRef.current;
    const requestRouteId = routeIdRef.current;
    const requestReactionFingerprint = reactionFingerprintRef.current;
    const requestPresentationMode = presentationModeRef.current;
    const requestViewport = viewportRef.current;
    const requestModel = modelRef.current;
    const aiFirst = workspaceContext !== null;
    const requestCandidateId = selectedRef.current?.id;
    const generation = requestGenerationRef.current + 1;
    requestGenerationRef.current = generation;
    requestControllerRef.current?.abort();
    const controller = new AbortController();
    requestControllerRef.current = controller;
    const isCurrentRequest = () => {
      if (requestGenerationRef.current !== generation || controller.signal.aborted) return false;
      // The AI request already contains an immutable, bounded chart context.
      // Keep waiting through normal live ticks; cancel only if the user moved
      // to another symbol/timeframe or explicitly stopped the request.
      if (aiFirst) return marketFingerprintRef.current === requestMarketFingerprint;
      return snapshotIdRef.current === requestSnapshotId
        && marketFingerprintRef.current === requestMarketFingerprint
        && projectionIdRef.current === requestProjectionId
        && routeIdRef.current === requestRouteId
        && reactionFingerprintRef.current === requestReactionFingerprint
        && presentationModeRef.current === requestPresentationMode
        && viewportRef.current === requestViewport
        && modelRef.current === requestModel;
    };
    setLoading(true);
    setError(null);
    setAssistantNotice(null);
    let streamingAssistantId: string | null = null;
    aiFirstRequestRef.current = aiFirst;

    try {
      const payload = {
        snapshotId: requestSnapshotId ?? "",
        task: nextTask,
        model: requestModel,
        selectedCandidateId: requestCandidateId,
        userQuestion: customQuestion,
        currentPrice,
        locale: "vi-VN" as const,
        viewport: requestViewport,
        presentationMode: requestPresentationMode,
        sourceBundle: snapshot ? {
          snapshot,
          candidates,
          reactionLevels: reactionLevelsRef.current,
          calibrationFingerprint: `uncalibrated:${snapshot.snapshotId}`,
        } : undefined,
        workspace: workspaceContext ?? undefined,
      };
      let data: (SidekickAnalyzeResponse & { error?: string }) | null = null;
      const activeCandidate = selectedRef.current;
      const activeProjection = projectionRef.current;
      // The live dashboard supplies a complete workspace context and is
      // AI-first. Keep the legacy engine-only response available for embedded
      // callers that have not migrated to that context yet.
      const reactionIntent = !aiFirst && normalizedQuestion ? detectReactionZoneIntent(normalizedQuestion) : null;
      const metaReply = !aiFirst && normalizedQuestion ? sidekickMetaReply(normalizedQuestion) : null;
      if (!aiFirst && nextTask === "CUSTOM_QUESTION" && metaReply) {
        const engineMessage: SidekickChatMessage = {
          id: nextChatMessageId("assistant"),
          role: "assistant",
          createdAt: Date.now(),
          source: "ENGINE",
          model: requestModel,
          content: metaReply,
        };
        const nextMessages = [...chatMessagesRef.current, engineMessage];
        chatMessagesRef.current = nextMessages;
        setChatMessages(nextMessages);
        return;
      }
      if (!aiFirst && nextTask === "CUSTOM_QUESTION" && normalizedQuestion && reactionIntent) {
        const engineMessage: SidekickChatMessage = {
          id: nextChatMessageId("assistant"),
          role: "assistant",
          createdAt: Date.now(),
          source: "ENGINE",
          model: requestModel,
          content: immediateEngineReply(
            normalizedQuestion,
            activeCandidate,
            activeProjection,
            reactionLevelsRef.current,
            pricePrecision,
          ),
        };
        const nextMessages = [...chatMessagesRef.current, engineMessage];
        chatMessagesRef.current = nextMessages;
        setChatMessages(nextMessages);
        return;
      }
      if (nextTask === "CUSTOM_QUESTION" && normalizedQuestion && (aiFirst || activeKey || normalizedQuestion !== DEFAULT_EXPLANATION_QUESTION)) {
        const conversationTurns = buildConversationTurns(chatMessagesRef.current, normalizedQuestion);
        const assistantId = nextChatMessageId("assistant");
        streamingAssistantId = assistantId;
        const assistantMessage: SidekickChatMessage = {
          id: assistantId,
          role: "assistant",
          createdAt: Date.now(),
          source: aiFirst ? "AI" : "ENGINE",
          model: requestModel,
          streaming: true,
          reasoningObserved: false,
          content: aiFirst
            ? "Sidekick đang đọc chart, chỉ báo và dữ liệu Futures đang mở…"
            : immediateEngineReply(normalizedQuestion, activeCandidate, activeProjection, reactionLevelsRef.current, pricePrecision),
        };
        const nextMessages = [...chatMessagesRef.current, assistantMessage];
        chatMessagesRef.current = nextMessages;
        setChatMessages(nextMessages);

        const updateStreamingMessage = (patch: Partial<SidekickChatMessage>) => {
          if (!isCurrentRequest()) return;
          const updated = chatMessagesRef.current.map((message) => message.id === assistantId ? { ...message, ...patch } : message);
          chatMessagesRef.current = updated;
          setChatMessages(updated);
        };
        if (aiFirst && workspaceContext) {
          const groundedWorkspace = enrichWorkspaceWithBoundaryLifecycles(workspaceContext, snapshot);
          const aiContext = toSidekickAiContext(groundedWorkspace);
          const aiRequest = {
            version: SIDEKICK_PLATFORM_VERSION,
            conversationId: `${aiContext.workspaceId}:${aiContext.conversationScope}:${aiContext.selectedSymbol}:${aiContext.selectedTimeframe}`,
            message: normalizedQuestion,
            context: aiContext,
            history: conversationTurns,
            model: requestModel,
          } as const;
          const created = await createSidekickAiRun(aiRequest, controller.signal);
          if (!isCurrentRequest()) return;
          if (created.status === "FAILED") {
            throw new SidekickAiApiError(created.errorCode ?? "AI_RUN_FAILED", 502, created.errorCode ?? "AI_RUN_FAILED");
          }
          if (created.status === "COMPLETED" && created.response) {
            updateStreamingMessage({
              streaming: false,
              source: "AI",
              content: created.response.summary,
              reasoningObserved: false,
              levels: created.response.levels,
              scanner: created.response.scanner,
              ...(created.response.actions[0] ? { action: created.response.actions[0], actionRunId: created.runId, actionStatus: "PENDING" as const } : {}),
            });
            setResponse(null);
            setError(null);
            return;
          }
          let streamedContent = "";
          const structured = await streamSidekickAiRun(created.streamUrl, {
            onDelta: (delta) => {
              streamedContent += delta;
              updateStreamingMessage({ content: streamedContent });
            },
            onAction: (action) => {
              if (!isCurrentRequest()) return;
              updateStreamingMessage({ action, actionRunId: created.runId, actionStatus: "PENDING" });
              setAssistantNotice(action.requiresConfirmation
                ? "Sidekick đã tạo một thao tác xem trước; cần xác nhận trước khi ghi dữ liệu hoặc đặt lệnh demo."
                : null);
            },
          }, controller.signal);
          if (!isCurrentRequest()) return;
          updateStreamingMessage({
            streaming: false,
            source: "AI",
            content: structured.summary,
            reasoningObserved: false,
            levels: structured.levels,
            scanner: structured.scanner,
          });
          setResponse(null);
          setError(null);
          return;
        }
        const chatResult = await postSidekickApi(SIDEKICK_CHAT_PATH, {
          snapshotId: requestSnapshotId,
          model: requestModel,
          ...(requestCandidateId ? { selectedCandidateId: requestCandidateId } : {}),
          currentPrice,
          pricePrecision,
          locale: "vi-VN",
          messages: conversationTurns,
          ...(payload.sourceBundle ? { sourceBundle: payload.sourceBundle } : {}),
          ...(payload.workspace ? { workspace: payload.workspace } : {}),
        }, activeKey, controller.signal);
        if (!isCurrentRequest()) return;
        if (!isSidekickChatApiResponse(chatResult)) throw new Error("Sidekick trả về câu trả lời chưa đầy đủ. Hãy thử lại.");
        if (chatResult.snapshotId !== requestSnapshotId
          || chatResult.marketFingerprint !== requestMarketFingerprint) {
          updateStreamingMessage({ streaming: false, source: "AI" });
          setAssistantNotice("Câu trả lời vừa nhận không còn khớp với snapshot hiện tại. Hãy gửi lại để Sidekick dùng đúng dữ liệu mới nhất.");
          return;
        }
        updateStreamingMessage({
          streaming: false,
          source: "AI",
          content: chatResult.content,
          reasoningObserved: chatResult.reasoningObserved,
        });
        if (chatResult.model !== requestModel) onModelChange?.(chatResult.model);
        setResponse(null);
        setAssistantNotice(null);
        return;
      }
      try {
        const parsedResponse = await postSidekickApi(SIDEKICK_ANALYZE_PATH, payload, activeKey, controller.signal);
        if (!isCurrentRequest()) return;
        if (parsedResponse !== undefined && !isAnalyzeResponse(parsedResponse)) {
          throw new Error("Sidekick trả về dữ liệu chưa đầy đủ. Hãy thử lại.");
        }
        data = isAnalyzeResponse(parsedResponse) ? parsedResponse : null;
      } catch (cause) {
        if (cause instanceof SidekickApiError && cause.code === "SIDEKICK_PROVIDER_NOT_CONFIGURED") {
          setPendingRequest({ task: nextTask, question: customQuestion });
          setKeyDialogOpen(true);
        }
        throw cause;
      }
      if (!data) throw new Error("Sidekick chưa có câu trả lời. Hãy thử lại.");
      if (!isCurrentRequest()) return;
      if (
        data.snapshotId !== requestSnapshotId
        || data.marketFingerprint !== requestMarketFingerprint
        || (data.projectionId ?? null) !== requestProjectionId
      ) {
        setResponse(null);
        setError(null);
        setAssistantNotice("Câu trả lời vừa nhận không còn khớp với snapshot hiện tại. Hãy gửi lại để Sidekick dùng đúng dữ liệu mới nhất.");
        return;
      }
      if (data.status === "NO_VALID_SETUP") {
        setResponse(null);
        setAssistantNotice("Mình đã nhận câu hỏi, nhưng hiện engine chưa có vùng entry đủ rõ để trả lời an toàn. Hãy đổi khung thời gian hoặc chờ dữ liệu tạo kịch bản mới.");
        return;
      }
      if (data.status === "STALE") {
        setResponse(null);
        setAssistantNotice("Dữ liệu vừa thay đổi trong lúc Sidekick đang đọc. Hãy gửi lại để mình trả lời theo snapshot mới nhất.");
        return;
      }
      if (data.status === "ERROR") {
        setResponse(null);
        setAssistantNotice("Sidekick đã nhận câu hỏi nhưng chưa đọc được dữ liệu thị trường hiện tại. Hãy chờ dữ liệu cập nhật rồi gửi lại.");
        return;
      }
      setAssistantNotice(null);
      setResponse(data);
      if (data.status === "FALLBACK") {
        setError(null);
        setAssistantNotice("VietAPI đang phản hồi chậm hoặc chưa trả đúng cấu trúc. Mình đã hiển thị câu trả lời từ engine; bạn vẫn có thể kết nối API rồi hỏi lại nếu muốn.");
      }
      if (data.chartOperations) onChartOperations?.(data.chartOperations);
    } catch (cause) {
      if (!isCurrentRequest() || (cause instanceof DOMException && cause.name === "AbortError")) return;
      if (streamingAssistantId) {
        const updated = chatMessagesRef.current.map((message) => message.id === streamingAssistantId
          ? aiFirst
            ? { ...message, streaming: false, source: "AI" as const, content: "Sidekick chưa nhận được câu trả lời từ VietAPI cho lượt này." }
            : { ...message, streaming: false, source: "ENGINE" as const }
          : message);
        chatMessagesRef.current = updated;
        setChatMessages(updated);
      }
      if (cause instanceof SidekickApiError && cause.code === "SIDEKICK_PROVIDER_NOT_CONFIGURED") {
        setPendingRequest({ task: nextTask, question: customQuestion });
        setKeyDialogOpen(true);
      }
      if (cause instanceof SidekickAiApiError) {
        setError(cause.code === "INVALID_PROVIDER_KEY"
          ? "Server-side VietAPI key không được provider chấp nhận hoặc chưa được nạp vào Pages Functions."
          : friendlyRequestError(cause.code, cause.status));
        setAssistantNotice(cause.code === "INVALID_PROVIDER_KEY"
          ? "Đây không phải key trong ô nhập của trình duyệt. Hãy kiểm tra secret VIETAPI_API_KEY trên deployment rồi retry deployment."
          : cause.code === "AUTH_REQUIRED" || cause.code === "AUTH_INVALID"
          ? "Sidekick cần phiên Supabase hợp lệ để lưu hội thoại và chạy AI server-side."
          : "Sidekick dùng key server-side; key không được gửi lại từ trình duyệt. Hãy thử lại sau khi upstream ổn định.");
      } else if (cause instanceof SidekickApiError && cause.code === "INVALID_PROVIDER_KEY") {
        setError("VietAPI không xác thực được key trên cả model đang chọn và model mặc định. Hãy kiểm tra kết nối trong Cài đặt.");
        setAssistantNotice("Sidekick chưa thể xác minh VietAPI key. Nếu key dùng được nơi khác, hãy bấm Kiểm tra kết nối để app tự phân biệt quyền model với lỗi key.");
      } else {
        setError(cause instanceof SidekickApiError
          ? friendlyRequestError(cause.code, cause.status)
          : cause instanceof Error ? cause.message : "Không thể kết nối với Sidekick.");
        if (!keyDialogOpen) {
          const invalidConversation = cause instanceof SidekickApiError
            && (cause.code === "INVALID_REQUEST" || cause.code === "INVALID_JSON" || cause.code === "QUESTION_TOO_LONG");
          const modelUnavailable = cause instanceof SidekickApiError && cause.code === "SIDEKICK_MODEL_UNAVAILABLE";
          setAssistantNotice(modelUnavailable
            ? "Tuyến upstream của model đang chọn vừa lỗi; API key không phải nguyên nhân. Sidekick đã giữ câu trả lời engine thay vì hiển thị lỗi thô."
            : invalidConversation
              ? "Mình đã nhận câu hỏi nhưng phiên trò chuyện chưa đồng bộ. Hãy gửi lại câu hỏi; API key không phải nguyên nhân của lỗi này."
              : "Mình đã nhận câu hỏi nhưng kết nối AI chưa sẵn sàng. Bạn có thể thử lại sau khi kiểm tra API key.");
        }
      }
    } finally {
      if (isCurrentRequest()) {
        requestControllerRef.current = null;
        aiFirstRequestRef.current = false;
        setLoading(false);
      }
    }
  };

  const handleKeyConnected = (key: string) => {
    const activeController = requestControllerRef.current;
    if (activeController) {
      requestGenerationRef.current += 1;
      activeController.abort();
      requestControllerRef.current = null;
      aiFirstRequestRef.current = false;
      const updated = chatMessagesRef.current.map((message) => message.streaming
        ? { ...message, streaming: false, source: "ENGINE" as const }
        : message);
      chatMessagesRef.current = updated;
      setChatMessages(updated);
      setLoading(false);
      setError(null);
      setAssistantNotice("Đã dừng câu trả lời cũ vì kết nối API vừa thay đổi.");
    }
    updateProviderKey(key);
    setKeyDialogOpen(false);
    const request = pendingRequest;
    setPendingRequest(null);
    if (request) void run(request.task, request.question, key, true);
  };

  const decideAction = async (messageId: string, actionRunId: string, actionId: string, decision: "CONFIRM" | "REJECT") => {
    if (pendingActionIdsRef.current.has(actionId)) return;
    pendingActionIdsRef.current.add(actionId);
    try {
      const result = await decideSidekickAiAction(actionRunId, actionId, decision);
      const updated = chatMessagesRef.current.map((message) => message.id === messageId ? { ...message, actionStatus: result.status } : message);
      chatMessagesRef.current = updated;
      setChatMessages(updated);
      if (result.status === "CONFIRMED") {
        const operation = chartOperationFromAiAction(result.action);
        if (operation) onChartOperations?.([operation]);
        if (!operation && result.action.type === "OPEN_SCANNER") {
          const timeframe = typeof result.action.payload.timeframe === "string" ? result.action.payload.timeframe : undefined;
          onOpenScanner?.(timeframe);
        }
        if (result.action.type === "CREATE_ALERT") {
          const definition = result.action.payload.definition;
          if (definition && typeof definition === "object" && !Array.isArray(definition)) {
            const saved = await createPersistentAlert(definition as AlertRule);
            setAssistantNotice(`Đã lưu alert ${saved.name} vào Supabase. Alert chỉ kích hoạt khi nến đóng đúng điều kiện.`);
          } else {
            setAssistantNotice("Đã xác nhận preview, nhưng câu hỏi chưa có đủ điều kiện bar-close để lưu alert.");
          }
          return;
        }
      }
      setAssistantNotice(result.status === "CONFIRMED"
        ? "Đã xác nhận thao tác. V1 ghi nhận quyết định và không tự đặt lệnh live."
        : result.status === "REJECTED" ? "Đã từ chối thao tác xem trước." : "Thao tác đã hết hạn.");
    } catch (cause) {
      setError(cause instanceof SidekickAiApiError ? friendlyRequestError(cause.code, cause.status) : "Không thể xác nhận thao tác AI.");
    } finally {
      pendingActionIdsRef.current.delete(actionId);
    }
  };

  const cancelRun = () => {
    requestGenerationRef.current += 1;
    requestControllerRef.current?.abort();
    requestControllerRef.current = null;
    aiFirstRequestRef.current = false;
    const updated = chatMessagesRef.current.map((message) => message.streaming ? { ...message, streaming: false } : message);
    chatMessagesRef.current = updated;
    setChatMessages(updated);
    setLoading(false);
    setError(null);
    setAssistantNotice("Đã dừng theo yêu cầu. Bạn có thể chỉnh câu hỏi rồi gửi lại.");
  };

  const streamingMessage = [...chatMessages].reverse().find((message) => message.role === "assistant" && message.streaming);
  const latestQuestion = [...chatMessages].reverse().find((message) => message.role === "user")?.content;
  const loadingStage = streamingMessage?.reasoningObserved
    ? "AI đang suy luận"
    : streamingMessage?.source === "AI"
      ? "AI đang trả lời trực tiếp"
      : loadingElapsed < 4
        ? "Đã nhận câu hỏi"
        : loadingElapsed < 8
          ? "Đang đối chiếu dữ liệu engine"
          : "Đang chờ VietAPI gửi dữ liệu";
  const pendingEngineReply = latestQuestion
    ? immediateEngineReply(latestQuestion, selectedRef.current, projectionRef.current, reactionLevelsRef.current, pricePrecision)
    : "Sidekick đang đọc đường giá và các điều kiện xác nhận hiện tại.";

  return (
    <section className="ui-panel-enter bg-[#181a20] p-4" aria-label="Sidekick">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="ui-alert-enter h-4 w-4 text-[#fcd535]" aria-hidden="true" />
            <h2 className="font-semibold text-[#eaecef]">Sidekick</h2>
            <span className="rounded-[3px] border border-[#2b3139] bg-[#0b0e11] px-1.5 py-0.5 text-[9px] font-medium text-[#848e9c]">{modelOption.label}</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-[#848e9c]">
            {workspaceContext
              ? "Trợ lý AI đọc chart, chỉ báo, Futures và tin tức theo câu hỏi của bạn."
              : "Xem trước các vùng giá có thể đi qua và điều kiện cần chờ."}
          </p>
        </div>
        {showConnectionControl && (
          <button
            type="button"
            onClick={() => {
              setPendingRequest(null);
              setKeyDialogOpen(true);
            }}
            className={`ui-pressable inline-flex h-8 flex-none items-center gap-1.5 rounded-[3px] border px-2.5 text-[10px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] ${providerKey ? "border-[#0ecb81]/40 text-[#0ecb81]" : "border-[#474d57] text-[#b7bdc6] hover:text-[#eaecef]"}`}
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            {providerKey ? "API đã kết nối" : "Kết nối API"}
          </button>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2" role="group" aria-label="Chọn kịch bản">
        {actions.map((action) => {
          const Icon = action.icon;
          const isActive = task === action.task;
          return (
            <button
              key={action.task}
              type="button"
              aria-pressed={isActive}
              onClick={() => setTask(action.task)}
              className={`ui-pressable flex min-h-11 items-center justify-center gap-1.5 rounded-[4px] border px-2 py-2 text-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] ${isActive ? "border-[#fcd535] bg-[#2b3139] shadow-[0_0_0_1px_rgba(252,213,53,0.08)]" : "border-[#2b3139] bg-[#1e2329] hover:border-[#474d57]"}`}
            >
              <Icon className={`h-3.5 w-3.5 flex-none ${isActive ? "text-[#fcd535]" : "text-[#5e6673]"}`} aria-hidden="true" />
              <span className="text-[10px] font-medium leading-4 text-[#eaecef]">{action.label}</span>
            </button>
          );
        })}
      </div>

      {selected && projection ? (
        <section key={projection.projectionId} className="engine-update-frame ui-panel-enter mt-4 rounded-[4px] border border-[#2b3139] bg-[#0b0e11] p-4" aria-labelledby="sidekick-price-path-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="sidekick-price-path-title" className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#fcd535]">Đường giá có thể đi</h3>
            <span className={`engine-fresh-badge rounded-[3px] px-1.5 py-1 text-[9px] font-medium ${selected.side === "LONG" ? "bg-[#163b32] text-[#0ecb81]" : "bg-[#3b2027] text-[#f6465d]"}`}>
              {selected.side === "LONG" ? "Kịch bản mua" : "Kịch bản bán"} · {qualityLabels[selected.setupQuality.label]}
            </span>
          </div>
          <p className="mt-3 text-sm font-semibold leading-5 text-[#eaecef]">{stateLabels[selected.state]}</p>
          <p className="mt-1 text-xs leading-5 text-[#848e9c]">{projection.summary}</p>
          <p className="mt-1 text-[9px] uppercase tracking-[0.1em] text-[#5e6673]">Theo nến đóng · Tiến độ tuần tự không lùi</p>

          {brief && (
            <div
              role="status"
              aria-label="Việc cần làm ngay"
              className={`mt-4 rounded-[4px] border p-3 ${brief.tone === "DANGER" ? "border-[#f6465d]/40 bg-[#3b2027]/60" : brief.tone === "CONFIRMED" ? "border-[#0ecb81]/35 bg-[#163b32]/45" : brief.tone === "WAIT" ? "border-[#fcd535]/35 bg-[#3d3215]/45" : "border-[#2b3139] bg-[#181a20]"}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[9px] font-medium uppercase tracking-[0.12em] text-[#848e9c]">
                  Việc cần làm ngay{projection.status === "FAILED" ? " · Đã dừng" : projection.progress.total > 0 ? ` · Bước ${currentPathStepNumber}/${projection.progress.total}` : ""}
                </p>
                <span className={`rounded-[3px] px-1.5 py-0.5 text-[9px] font-semibold ${brief.tone === "DANGER" ? "bg-[#f6465d]/15 text-[#f6465d]" : brief.tone === "CONFIRMED" ? "bg-[#0ecb81]/15 text-[#0ecb81]" : "bg-[#fcd535]/10 text-[#fcd535]"}`}>
                  {brief.label}
                </span>
              </div>
              <div className="mt-2 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#eaecef]">{brief.title}</p>
                  <p className="mt-1 text-[10px] leading-4 text-[#b7bdc6]">{brief.instruction}</p>
                </div>
                {brief.zone && (
                  <data value={brief.zone.mid} className="whitespace-nowrap font-mono text-xs font-semibold text-[#eaecef]">
                    {formatZone(brief.zone, pricePrecision)}
                  </data>
                )}
              </div>
            </div>
          )}

          <div className="mt-3 grid grid-cols-3 overflow-hidden rounded-[4px] border border-[#2b3139] bg-[#181a20]" aria-label="Chỉ số lộ trình">
            <div className="border-r border-[#2b3139] px-2 py-2.5">
              <p className="text-[9px] text-[#5e6673]">Bước hiện tại</p>
              <p className={`mt-1 text-xs font-semibold ${projection.status === "FAILED" ? "text-[#f6465d]" : "text-[#eaecef]"}`}>{currentPathStepLabel}</p>
              <div
                role="progressbar"
                aria-label="Tiến độ lộ trình"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={projection.progress.percent}
                className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#2b3139]"
              >
                <span className="block h-full rounded-full bg-[#fcd535] transition-[width] duration-300" style={{ width: `${projection.progress.percent}%` }} />
              </div>
              <p className="mt-1 text-[8px] text-[#5e6673]">{projection.progress.completed} đã xong</p>
            </div>
            <div className="border-r border-[#2b3139] px-2 py-2.5">
              <p className="text-[9px] text-[#5e6673]">Cách bước tới</p>
              <p className="mt-1 text-xs font-semibold text-[#eaecef]">
                {projection.progress.distanceToCurrentPercent === undefined
                  ? "Chưa có giá"
                  : projection.progress.distanceToCurrentPercent === 0
                    ? "Đang ở vùng"
                    : `${projection.progress.distanceToCurrentPercent.toFixed(2)}%`}
              </p>
            </div>
            <div className="px-2 py-2.5">
              <p className="text-[9px] text-[#5e6673]">Đích gần / mốc dừng</p>
              <p className={`mt-1 text-xs font-semibold ${nearestRewardRisk !== undefined && nearestRewardRisk < 1 ? "text-[#f6465d]" : "text-[#eaecef]"}`}>
                {nearestRewardRisk && Number.isFinite(nearestRewardRisk) ? `1 : ${nearestRewardRisk.toFixed(1)}` : "Chưa đủ dữ liệu"}
              </p>
            </div>
          </div>

          {projection.steps.length > 0 ? (
            <>
              <div className="mt-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-medium text-[#b7bdc6]">Các bước của lộ trình</p>
                  <p className="mt-0.5 text-[9px] text-[#5e6673]">
                    {projection.status === "FAILED"
                      ? "Lộ trình đã dừng; có thể mở để xem lại"
                      : routeExpanded
                        ? "Đang hiển thị toàn bộ lộ trình"
                        : "Tập trung vào bước hiện tại và kế tiếp"}
                  </p>
                </div>
                {projection.steps.length > 2 && (
                  <button
                    type="button"
                    aria-expanded={routeExpanded}
                    aria-controls="sidekick-price-path-steps"
                    onClick={() => setRouteExpanded((expanded) => !expanded)}
                    className="ui-pressable inline-flex min-h-8 flex-none items-center gap-1.5 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2.5 text-[9px] font-medium text-[#b7bdc6] hover:border-[#474d57] hover:text-[#eaecef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535]"
                  >
                    {routeExpanded ? "Thu gọn" : `Xem đủ ${projection.steps.length} bước`}
                    <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${routeExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                )}
              </div>
              <ol id="sidekick-price-path-steps" className="mt-3 space-y-0" aria-label="Đường giá có thể đi">
                {projection.observedPrice !== undefined && (
                  <li className="sidekick-path-step grid grid-cols-[1rem_minmax(0,1fr)_auto] gap-3 border-l border-[#2b3139] pb-4 pl-3 text-xs" style={{ "--motion-index": 0 } as CSSProperties}>
                    <span aria-hidden="true" className="-ml-[1.15rem] mt-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#848e9c] bg-[#0b0e11]" />
                    <div>
                      <p className="font-medium text-[#b7bdc6]">Giá hiện tại</p>
                      <p className="mt-1 text-[10px] leading-4 text-[#5e6673]">Điểm bắt đầu của lộ trình đang theo dõi.</p>
                    </div>
                    <data value={projection.observedPrice} className="font-mono font-medium text-[#eaecef]">{formatPrice(projection.observedPrice, pricePrecision)}</data>
                  </li>
                )}
                {visiblePathSteps.map(({ step, index }, visibleIndex) => {
                  const current = step.progress === "CURRENT";
                  const done = step.progress === "DONE";
                  const last = visibleIndex === visiblePathSteps.length - 1;
                  return (
                    <li
                      key={step.id}
                      aria-current={current ? "step" : undefined}
                      style={{ "--motion-index": visibleIndex + (projection.observedPrice !== undefined ? 1 : 0) } as CSSProperties}
                      className={`sidekick-path-step grid grid-cols-[1rem_minmax(0,1fr)_auto] gap-3 pl-3 text-xs ${last ? "" : "border-l border-[#2b3139] pb-4"} ${current ? "rounded-r-[4px] bg-[#3d3215]/25 py-2 pr-2" : done ? "opacity-80" : ""}`}
                    >
                      <span aria-hidden="true" className={`-ml-[1.2rem] mt-0.5 flex h-3 w-3 items-center justify-center rounded-full border-2 ${current ? "sidekick-current-node border-[#fcd535] bg-[#fcd535]" : done ? "border-[#0ecb81] bg-[#0ecb81]" : "border-[#474d57] bg-[#0b0e11]"}`}>
                        {done && <Check className="h-2 w-2 text-[#0b0e11]" strokeWidth={3} />}
                      </span>
                      <div className="min-w-0">
                        <span className="sr-only">{progressLabels[step.progress]}. </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className={`font-medium ${current ? "text-[#fcd535]" : done ? "text-[#0ecb81]" : "text-[#b7bdc6]"}`}>{step.title}</p>
                          <span className={`rounded-[3px] px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.08em] ${current ? "bg-[#fcd535]/10 text-[#fcd535]" : done ? "bg-[#0ecb81]/10 text-[#0ecb81]" : step.progress === "NEXT" ? "bg-[#2b3139] text-[#b7bdc6]" : "bg-[#181a20] text-[#5e6673]"}`}>
                            {progressBadgeLabels[step.progress]}
                          </span>
                        </div>
                        <p className="mt-1 text-[10px] leading-4 text-[#5e6673]">{step.instruction}</p>
                      </div>
                      <data value={step.zone.mid} className="whitespace-nowrap font-mono font-medium text-[#eaecef]">{formatZone(step.zone, pricePrecision)}</data>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <p className="mt-4 border-y border-[#2b3139] py-3 text-xs leading-5 text-[#848e9c]">Chưa đủ dữ liệu để xếp một lộ trình giá an toàn.</p>
          )}

          <div role="note" aria-label="Khi nào bỏ kịch bản" className="ui-stagger-item mt-4 border-l-2 border-[#f6465d] bg-[#3b2027]/60 px-3 py-2.5" style={{ "--motion-index": projection.steps.length + 1 } as CSSProperties}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#f6465d]">{projection.failure.title}</p>
                <p className="mt-1 text-[10px] leading-4 text-[#b7bdc6]">{projection.failure.instruction}</p>
              </div>
              <data value={projection.failure.zone.mid} className="whitespace-nowrap font-mono text-xs font-medium text-[#f6465d]">{formatZone(projection.failure.zone, pricePrecision)}</data>
            </div>
          </div>
          {projection.warnings.length > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label="Lưu ý cho kịch bản">
              {projection.warnings.map((warning) => (
                <li key={warning} className="flex gap-2 text-[10px] leading-4 text-[#f0b90b]">
                  <AlertTriangle className="mt-0.5 h-3 w-3 flex-none" aria-hidden="true" />
                  <span>{warning}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[10px] leading-4 text-[#5e6673]">Đây là kịch bản có điều kiện; không cam kết hướng đi và không dự đoán thời điểm chạm.</p>
        </section>
      ) : (
        <div className="ui-panel-enter mt-4 rounded-[4px] border border-dashed border-[#2b3139] px-4 py-5 text-center">
          <p className="text-sm font-medium text-[#b7bdc6]">Chưa có vùng mua hoặc bán đủ rõ.</p>
          <p className="mt-1 text-xs leading-5 text-[#5e6673]">
            {workspaceContext
              ? "Đây chỉ là trạng thái engine; bạn vẫn có thể hỏi Sidekick AI về chart, Ichimoku, M15 hoặc tin tức mới."
              : "Sidekick sẽ tự cập nhật khi dữ liệu tạo được một kế hoạch có vùng theo dõi và mốc nên dừng."}
          </p>
        </div>
      )}

      <button
        type="button"
        disabled={!snapshotIdRef.current}
        aria-busy={loading}
        onClick={() => loading
          ? cancelRun()
          : void run("CUSTOM_QUESTION", question.trim() || DEFAULT_EXPLANATION_QUESTION)}
        className={`ui-pressable mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-[3px] border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] disabled:cursor-not-allowed disabled:opacity-40 ${loading ? "border-[#f6465d]/40 bg-[#3b2027]/60 text-[#f6465d]" : "border-[#4b421f] bg-[#3d3215]/40 text-[#fcd535] hover:bg-[#3d3215]/70"}`}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
        {loading ? "Dừng phân tích" : "Nhờ AI giải thích"}
      </button>

      {snapshotIdRef.current && (
        <div className="mt-3" aria-label="Gợi ý câu hỏi">
          <p className="text-[10px] text-[#5e6673]">Hỏi nhanh</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {quickQuestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => {
                  setQuestion(suggestion);
                  requestAnimationFrame(() => questionInputRef.current?.focus());
                }}
                className="ui-pressable rounded-full border border-[#2b3139] bg-[#1e2329] px-2.5 py-1.5 text-[10px] text-[#b7bdc6] hover:border-[#474d57] hover:text-[#eaecef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535]"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      )}

      {(chatMessages.length > 0 || loading || assistantNotice) && (
        <section ref={conversationRef} aria-label="Cuộc trò chuyện Sidekick" className="mt-4 space-y-2.5">
          {chatMessages.map((message) => message.role === "user" ? (
            <div key={message.id} className="flex justify-end">
              <div className="max-w-[88%] rounded-[10px_10px_2px_10px] bg-[#fcd535] px-3 py-2 text-xs leading-5 text-[#181a20] shadow-[0_8px_24px_rgba(0,0,0,0.18)]">
                <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-[#181a20]/60">Bạn</p>
                <p className="mt-0.5 whitespace-pre-wrap">{message.content}</p>
              </div>
            </div>
          ) : (
            <div
              key={message.id}
              role={message.streaming ? "status" : undefined}
              aria-label={message.streaming ? "Trạng thái AI" : undefined}
              aria-live={message.streaming ? "polite" : undefined}
              className="ui-alert-enter flex items-start gap-2.5"
            >
              <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full border border-[#4b421f] bg-[#3d3215]/60 text-[#fcd535]">
                <Sparkles className={`h-3.5 w-3.5 ${message.streaming ? "animate-pulse" : ""}`} aria-hidden="true" />
              </span>
              <div className="max-w-[88%] rounded-[10px_10px_10px_2px] border border-[#2b3139] bg-[#111318] px-3 py-2.5 text-xs leading-5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-[#fcd535]">Sidekick</p>
                  <span className={`rounded-full border px-1.5 py-0.5 text-[8px] ${message.source === "AI" ? "border-[#0ecb81]/30 text-[#0ecb81]" : "border-[#474d57] text-[#848e9c]"}`}>
                    {message.source === "AI" ? `${sidekickModelOption(message.model ?? model).label} · VietAPI` : "Engine · phản hồi tức thì"}
                  </span>
                  {message.streaming && <span className="text-[9px] text-[#5e6673]">{loadingStage} · {loadingElapsed}s</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[#b7bdc6]">{message.content}</p>
                {message.levels && message.levels.length > 0 && (
                  <div className="mt-3 rounded-[4px] border border-[#2b3139] bg-[#0b0e11] px-2.5 py-2" aria-label="Các mức Chart Copilot">
                    <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-[#848e9c]">Mức engine đã kiểm chứng</p>
                    <div className="mt-1.5 grid gap-1">
                      {message.levels.slice(0, 8).map((level, index) => (
                        <div key={`${level.type}-${level.low}-${index}`} className="flex items-center justify-between gap-2 text-[10px]">
                          <span className={level.type === "SUPPORT" ? "text-[#0ecb81]" : level.type === "RESISTANCE" ? "text-[#f6465d]" : "text-[#fcd535]"}>{level.label ?? level.type}</span>
                          <span className="font-mono text-[#eaecef]">{formatPrice(level.low, pricePrecision)}{level.high !== level.low ? ` – ${formatPrice(level.high, pricePrecision)}` : ""}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {message.scanner && (
                  <div className="mt-3 rounded-[4px] border border-[#2b3139] bg-[#0b0e11] px-2.5 py-2" aria-label="Kết quả AI Scanner">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-[#848e9c]">AI Scanner · {message.scanner.plan.timeframe}</p>
                      <span className={`text-[9px] font-semibold ${message.scanner.status === "READY" ? "text-[#0ecb81]" : "text-[#fcd535]"}`}>{message.scanner.status}</span>
                    </div>
                    <p className="mt-1 text-[10px] text-[#b7bdc6]">{message.scanner.matches.length ? `Tìm thấy ${message.scanner.matches.length} setup phù hợp.` : "Chưa có kết quả phù hợp trong dữ liệu scanner hiện tại."}</p>
                    {message.scanner.matches.length > 0 && (
                      <div className="mt-1.5 grid gap-1">
                        {message.scanner.matches.slice(0, 6).map((match) => (
                          <div key={`${match.symbol}-${match.timeframe}`} className="flex items-center justify-between gap-2 text-[10px]">
                            <span className={match.type === "LONG" ? "text-[#0ecb81]" : "text-[#f6465d]"}>{match.symbol} · {match.type}</span>
                            <span className="font-mono text-[#eaecef]">{match.score} điểm · {match.distancePercent.toFixed(2)}%</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {message.scanner.unsupportedConditions.length > 0 && <p className="mt-2 text-[9px] leading-4 text-[#fcd535]">{message.scanner.unsupportedConditions.join(" ")}</p>}
                  </div>
                )}
                {message.action && (
                  <div className="mt-3 rounded-[4px] border border-[#fcd535]/30 bg-[#3d3215]/35 px-2.5 py-2 text-[10px] text-[#fcd535]" aria-label="Thao tác Sidekick xem trước">
                    <p className="font-semibold">Xem trước thao tác · {message.action.permission === "DEMO_WRITE" ? "Futures Demo" : "cần xác nhận"}</p>
                    <p className="mt-1 text-[#b7bdc6]">{message.action.type.replaceAll("_", " ")} · hết hạn sau {Math.max(0, Math.round((message.action.expiresAt - Date.now()) / 60_000))} phút</p>
                    <p className="mt-1 break-all font-mono text-[9px] text-[#848e9c]">ID: {message.action.id}</p>
                    {message.actionStatus && message.actionStatus !== "PENDING" && (
                      <p className="mt-2 font-semibold text-[#b7bdc6]">
                        Trạng thái: {message.actionStatus === "CONFIRMED" ? "đã xác nhận" : message.actionStatus === "REJECTED" ? "đã từ chối" : "đã hết hạn"}
                      </p>
                    )}
                    {message.actionStatus === "PENDING" && message.actionRunId && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="rounded-[4px] bg-[#0ecb81] px-2.5 py-1.5 text-[10px] font-semibold text-[#0b1e16] transition hover:bg-[#16d995] disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label="Xác nhận thao tác"
                          onClick={() => void decideAction(message.id, message.actionRunId!, message.action.id, "CONFIRM")}
                        >
                          Xác nhận
                        </button>
                        <button
                          type="button"
                          className="rounded-[4px] border border-[#f6465d]/60 px-2.5 py-1.5 text-[10px] font-semibold text-[#f6465d] transition hover:bg-[#f6465d]/10 disabled:cursor-not-allowed disabled:opacity-50"
                          aria-label="Từ chối thao tác"
                          onClick={() => void decideAction(message.id, message.actionRunId!, message.action.id, "REJECT")}
                        >
                          Từ chối
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {message.streaming && (
                  <div className="mt-2 flex items-center gap-1" aria-label={message.reasoningObserved ? "AI đang suy luận" : "AI đang phản hồi"}>
                    <span className="h-1.5 w-5 animate-pulse rounded-full bg-[#fcd535]" />
                    <span className="h-1.5 w-3 animate-pulse rounded-full bg-[#fcd535]/55 [animation-delay:160ms]" />
                    <span className="h-1.5 w-2 animate-pulse rounded-full bg-[#fcd535]/25 [animation-delay:320ms]" />
                  </div>
                )}
                {!message.streaming && message.source === "AI" && message.reasoningObserved && (
                  <p className="mt-2 border-t border-[#2b3139] pt-2 text-[9px] text-[#5e6673]">
                    Đã suy luận và đối chiếu với snapshot; nội dung hiển thị là kết luận cùng lý do có thể kiểm chứng.
                  </p>
                )}
              </div>
            </div>
          ))}
          {loading && !streamingMessage && (
            <div
              role="status"
              aria-label="Trạng thái AI"
              aria-live="polite"
              className="ui-alert-enter flex items-start gap-2.5"
            >
              <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full border border-[#4b421f] bg-[#3d3215]/60 text-[#fcd535]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div className="max-w-[88%] rounded-[10px_10px_10px_2px] border border-[#2b3139] bg-[#111318] px-3 py-2.5 text-xs leading-5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-[#fcd535]">Sidekick</p>
                  <span className="text-[9px] text-[#5e6673]">{loadingStage} · {loadingElapsed}s</span>
                </div>
                <p className="mt-1 text-[#b7bdc6]">{pendingEngineReply}</p>
                <div className="mt-2 flex items-center gap-1" aria-hidden="true">
                  <span className="h-1.5 w-5 animate-pulse rounded-full bg-[#fcd535]" />
                  <span className="h-1.5 w-3 animate-pulse rounded-full bg-[#fcd535]/55 [animation-delay:160ms]" />
                  <span className="h-1.5 w-2 animate-pulse rounded-full bg-[#fcd535]/25 [animation-delay:320ms]" />
                </div>
              </div>
            </div>
          )}
          {assistantNotice && !loading && (
            <div role="status" aria-live="polite" className="ui-alert-enter flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full border border-[#4b421f] bg-[#3d3215]/60 text-[#fcd535]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div className="max-w-[88%] rounded-[10px_10px_10px_2px] border border-[#2b3139] bg-[#111318] px-3 py-2.5 text-xs leading-5 text-[#b7bdc6]">
                {assistantNotice}
              </div>
            </div>
          )}
        </section>
      )}

      {response?.renderedNarrative && (
        <div key={response.requestId} role="status" aria-live="polite" className="ui-alert-enter mt-4 rounded-[4px] border border-[#4b421f] bg-[#3d3215]/40 p-4 text-xs leading-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#fcd535]">Sidekick trả lời</p>
            <span className="rounded-[3px] border border-[#4b421f] px-1.5 py-0.5 text-[9px] text-[#848e9c]">
              {response.status === "SUCCESS" ? `${sidekickModelOption(response.model).label} · VietAPI` : "Engine · trả lời nhanh"}
            </span>
          </div>
          <p className="mt-3 text-sm font-semibold text-[#eaecef]">{response.renderedNarrative.headline}</p>
          <p className="mt-1 text-[#b7bdc6]">{response.renderedNarrative.opening}</p>
          <details className="group mt-3 border-t border-[#4b421f] pt-2">
            <summary className="ui-pressable flex min-h-9 cursor-pointer list-none items-center justify-between rounded-[3px] px-2 text-[10px] font-medium text-[#848e9c] hover:bg-[#2b3139]/60 hover:text-[#eaecef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535]">
              <span>Xem phân tích chi tiết</span>
              <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="ui-panel-enter pb-1">
              <p className="mt-3 text-[#fcd535]">{response.renderedNarrative.scenario}</p>
              <p className="mt-2 text-[#b7bdc6]">{response.renderedNarrative.expectedPath}</p>
              {response.renderedNarrative.pathSteps.length > 0 && (
                <ol className="mt-3 space-y-2 border-l border-[#4b421f] pl-3 text-[#b7bdc6]" aria-label="Các bước Sidekick giải thích">
                  {response.renderedNarrative.pathSteps.map((step, index) => (
                    <li key={`${step}-${index}`}>
                      <span className="mr-1.5 font-mono text-[#fcd535]">{index + 1}.</span>{step}
                    </li>
                  ))}
                </ol>
              )}
              {response.renderedNarrative.reasons.length > 0 && (
                <ul className="mt-3 space-y-2 text-[#b7bdc6]">
                  {response.renderedNarrative.reasons.map((reason, index) => (
                    <li key={`${reason}-${index}`} className="flex gap-2">
                      <span aria-hidden="true" className="text-[#fcd535]">•</span>
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              )}
              {response.renderedNarrative.contradictions.length > 0 && (
                <div className="mt-3 rounded-[3px] bg-[#3b2027]/60 p-3 text-[#f6465d]">
                  <p className="font-medium">Điểm còn mâu thuẫn</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    {response.renderedNarrative.contradictions.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
                  </ul>
                </div>
              )}
              <div className="mt-3 rounded-[3px] border border-[#0ecb81]/20 bg-[#163b32]/40 p-3">
                <p className="text-[10px] uppercase tracking-[0.1em] text-[#0ecb81]">Vùng entry tham chiếu</p>
                <p className="mt-1 text-[#b7bdc6]">{response.renderedNarrative.entry}</p>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="rounded-[3px] bg-[#181a20] p-3">
                  <p className="text-[10px] uppercase tracking-[0.1em] text-[#848e9c]">Điều kiện xác nhận</p>
                  <p className="mt-1 text-[#b7bdc6]">{response.renderedNarrative.confirmation}</p>
                </div>
                <div className="rounded-[3px] bg-[#3b2027]/50 p-3">
                  <p className="text-[10px] uppercase tracking-[0.1em] text-[#f6465d]">Điều kiện dừng</p>
                  <p className="mt-1 text-[#b7bdc6]">{response.renderedNarrative.invalidation}</p>
                </div>
              </div>
              <p className="mt-3 text-[#848e9c]">{response.renderedNarrative.quality}</p>
              <p className="mt-3 border-t border-[#4b421f] pt-3 text-[#b7bdc6]">{response.renderedNarrative.finalConclusion}</p>
            </div>
          </details>
        </div>
      )}

      {error && <p role="alert" className="ui-alert-enter mt-3 rounded-[4px] bg-[#3b2027] px-3 py-2 text-xs leading-5 text-[#f6465d]">{error}</p>}

      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!loading && question.trim()) void run("CUSTOM_QUESTION", question.trim());
        }}
      >
        <div className="flex items-end justify-between gap-3">
          <label htmlFor="sidekick-question" className="text-xs font-medium text-[#b7bdc6]">Hỏi Sidekick</label>
          <span className="text-[9px] text-[#5e6673]">AI dùng dữ liệu chart đang mở</span>
        </div>
        <div className="relative mt-2">
          <input
            ref={questionInputRef}
            id="sidekick-question"
            aria-label="Bạn muốn hỏi thêm điều gì?"
            value={question}
            disabled={!snapshotIdRef.current}
            maxLength={500}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ví dụ: Entry tối ưu đang ở đâu và cần chờ gì?"
            className="h-11 w-full rounded-[3px] border border-[#474d57] bg-[#0b0e11] py-3 pl-3 pr-12 text-xs text-[#eaecef] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[#5e6673] focus:border-[#fcd535] focus:shadow-[0_0_0_2px_rgba(252,213,53,0.08)] disabled:cursor-not-allowed disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={loading || !snapshotIdRef.current || !question.trim()}
            aria-label="Gửi câu hỏi cho Sidekick"
            className="ui-pressable absolute inset-y-1.5 right-1.5 flex w-8 items-center justify-center rounded-[3px] bg-[#fcd535] text-[#181a20] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </form>

      <ApiKeyDialog
        open={keyDialogOpen}
        sessionKey={providerKey}
        model={model}
        onClose={() => {
          setKeyDialogOpen(false);
          setPendingRequest(null);
        }}
        onConnected={handleKeyConnected}
        onCleared={() => {
          const activeController = requestControllerRef.current;
          if (activeController) {
            requestGenerationRef.current += 1;
            activeController.abort();
            requestControllerRef.current = null;
            aiFirstRequestRef.current = false;
            const updated = chatMessagesRef.current.map((message) => message.streaming
              ? { ...message, streaming: false, source: "ENGINE" as const }
              : message);
            chatMessagesRef.current = updated;
            setChatMessages(updated);
            setLoading(false);
            setError(null);
            setAssistantNotice("Đã dừng câu trả lời cũ vì API key đã được xóa.");
          }
          updateProviderKey("");
          setPendingRequest(null);
        }}
      />
    </section>
  );
}
