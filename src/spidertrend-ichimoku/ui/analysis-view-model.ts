import type {
  AnalysisChange,
  ConfidenceBreakdownItem,
  DecisionBranch,
  DisplayLevel,
  IchimokuAnalysisSnapshot,
} from "../types.js";
import { plainTradingText, targetDisplayLabel } from "../../presentation/everyday-language.js";

export interface AnalysisPanelViewModel {
  header: {
    title: string;
    status: string;
    latestClose: string;
    nextCloseHint: string;
  };
  hero: {
    actionState: string;
    headline: string;
    summary: string;
    advice: string;
    clarity: string;
    confidence: string;
  };
  reaction?: {
    title: string;
    detail: string;
    price: string;
    component: string;
    chartCoordinate: number;
  };
  currentPosition: string;
  bullish: DecisionBranch;
  bearish: DecisionBranch;
  bullishPath: string[];
  bearishPath: string[];
  nextCandleWatch: string;
  levelMap: Array<DisplayLevel & { zone: string }>;
  targets: Array<{
    id: string;
    rank: string;
    title: string;
    zone: string;
    percent: string;
    distanceAtr: string;
    confluences: string[];
    reachability: number;
    breakScore: number;
    interpretation: string;
  }>;
  invalidations: Array<{
    type: string;
    title: string;
    price: string;
    label: string;
  }>;
  reasons: string[];
  warnings: string[];
  confidenceExplanation: string;
  confidenceBreakdown: ConfidenceBreakdownItem[];
  mtfNarrative: string;
  mtf: Array<{
    timeframe: string;
    bias: string;
    regime: string;
    relation: string;
    lastClose: string;
  }>;
  changes: AnalysisChange[];
  technical: Array<{ label: string; value: string }>;
}

function price(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

function formatDate(value: number): string {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour12: false,
  }).format(new Date(value));
}

function biasLabel(value: string): string {
  if (value === "BULLISH") return "Nghiêng tăng";
  if (value === "BEARISH") return "Nghiêng giảm";
  return "Chưa rõ hướng";
}

function relationLabel(value: string): string {
  if (value === "ALIGNED") return "Đồng thuận";
  if (value === "CONFLICTING") return "Xung đột";
  return "Trung tính";
}

function regimeLabel(value: string): string {
  const labels: Record<string, string> = {
    STRONG_BULL: "Tăng mạnh",
    WEAK_BULL: "Nghiêng tăng",
    BULL_PULLBACK: "Điều chỉnh trong xu hướng tăng",
    NEUTRAL_RANGE: "Đi ngang",
    TRANSITION: "Giằng co",
    BEAR_PULLBACK: "Hồi trong xu hướng giảm",
    WEAK_BEAR: "Nghiêng giảm",
    STRONG_BEAR: "Giảm mạnh",
  };
  return labels[value] ?? value;
}

function actionLabel(value: string): string {
  const labels: Record<string, string> = {
    WAIT: "Nên chờ",
    WATCH: "Đang theo dõi vùng quyết định",
    SETUP_FORMING: "Kịch bản đang hình thành",
    CONFIRMED: "Kịch bản đã xác nhận",
    WEAKENING: "Kịch bản đang suy yếu",
    INVALIDATED: "Kịch bản trước không còn đúng",
  };
  return labels[value] ?? value;
}

function clarityLabel(value: string): string {
  if (value === "HIGH") return "Cao";
  if (value === "MEDIUM") return "Trung bình";
  return "Thấp";
}

export function buildAnalysisPanelViewModel(snapshot: IchimokuAnalysisSnapshot): AnalysisPanelViewModel {
  const explanation = snapshot.explanation;
  const latestAtr = snapshot.atr[snapshot.atr.length - 1];

  return {
    header: {
      title: `GÓC NHÌN XU HƯỚNG — ${snapshot.symbol} — ${snapshot.timeframe}`,
      status: "Phân tích đã xác nhận từ nến đóng · Không dùng nến đang hình thành",
      latestClose: `Nến gần nhất: ${formatDate(snapshot.candleCloseTime)}`,
      nextCloseHint: "Phân tích sẽ đổi sau khi nến tiếp theo đóng.",
    },
    hero: {
      actionState: actionLabel(explanation.actionState),
      headline: plainTradingText(explanation.headline),
      summary: plainTradingText(explanation.summary),
      advice: plainTradingText(explanation.actionAdvice),
      clarity: clarityLabel(explanation.signalClarity),
      confidence: `${snapshot.confidenceScore}/100`,
    },
    reaction: explanation.currentReaction
      ? {
          title: plainTradingText(explanation.currentReaction.title),
          detail: plainTradingText(explanation.currentReaction.explanation),
          price: price(explanation.currentReaction.price),
          component: plainTradingText(explanation.currentReaction.component),
          chartCoordinate: explanation.currentReaction.chartCoordinate,
        }
      : undefined,
    currentPosition: explanation.currentPosition,
    bullish: explanation.bullishConfirmation,
    bearish: explanation.bearishConfirmation,
    bullishPath: explanation.bullishPath,
    bearishPath: explanation.bearishPath,
    nextCandleWatch: explanation.nextCandleWatch,
    levelMap: explanation.levelMap.map(level => ({
      ...level,
      zone: level.priceMin === level.priceMax
        ? price(level.priceMin)
        : `${price(level.priceMin)}–${price(level.priceMax)}`,
    })),
    targets: snapshot.targets.map((target, index) => {
      const percent = `${Math.abs(target.distancePercentMin).toFixed(2)}%–${Math.abs(target.distancePercentMax).toFixed(2)}%`;
      const destinationOrder = snapshot.targets
        .slice(0, index)
        .filter((item) => item.rank !== "CHECKPOINT").length;
      const title = target.rank === "CHECKPOINT"
        ? targetDisplayLabel("CHECKPOINT")
        : destinationOrder === 0
          ? "Mục tiêu gần"
          : destinationOrder === 1
            ? "Mục tiêu tiếp theo"
            : destinationOrder === 2
              ? "Mục tiêu xa"
              : "Mục tiêu xa tiếp theo";
      const interpretation = target.rank === "CHECKPOINT"
        ? "Đây là mốc gần để quan sát phản ứng, chưa phải đích chính."
        : target.breakScore < target.reachabilityScore
          ? "Giá có thể tìm tới vùng này dễ hơn việc phá ngay trong lần chạm đầu tiên."
          : "Nếu giá tới được vùng này, khả năng phá tương đối thuận lợi hơn.";
      return {
        id: target.id,
        rank: target.rank,
        title,
        zone: `${price(target.priceMin)}–${price(target.priceMax)}`,
        percent,
        distanceAtr: `${target.distanceAtr.toFixed(2)} nhịp biến động`,
        confluences: target.confluences.map(level => plainTradingText(level.label)),
        reachability: target.reachabilityScore,
        breakScore: target.breakScore,
        interpretation,
      };
    }),
    invalidations: snapshot.invalidations.map(level => ({
      type: level.type,
      title: level.type === "SOFT" ? "Tín hiệu đang yếu đi" : level.type === "STRUCTURAL" ? "Cần thận trọng hơn" : "Nên bỏ kịch bản",
      price: price(level.price),
      label: plainTradingText(level.label),
    })),
    reasons: explanation.reasons.map(plainTradingText),
    warnings: explanation.warnings.map(plainTradingText),
    confidenceExplanation: plainTradingText(explanation.confidenceExplanation),
    confidenceBreakdown: explanation.confidenceBreakdown,
    mtfNarrative: plainTradingText(explanation.mtfNarrative),
    mtf: snapshot.timeframeContext.map(row => ({
      timeframe: row.timeframe,
      bias: biasLabel(row.bias),
      regime: regimeLabel(row.regime),
      relation: relationLabel(row.relationshipToPrimary),
      lastClose: formatDate(row.lastClosedCandleTime),
    })),
    changes: explanation.changeLog,
    technical: [
      { label: "Vị trí giá", value: snapshot.features.pricePosition },
      { label: "Đường nhanh so với đường chính", value: snapshot.features.tenkanVsKijun },
      { label: "Vùng xu hướng phía trước", value: snapshot.features.futureCloudPolarity },
      { label: "Độ rộng vùng xu hướng", value: `${snapshot.features.cloudThicknessAtr.toFixed(2)} nhịp biến động` },
      { label: "Mức thoáng của đường đi", value: `${Math.round(snapshot.features.chikouClearanceScore)}/100` },
      { label: "Độ dao động hiện tại", value: latestAtr === undefined ? "Chưa đủ dữ liệu" : price(latestAtr) },
    ],
  };
}
