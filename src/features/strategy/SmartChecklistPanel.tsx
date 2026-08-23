import { useMemo } from "react";
import type { IchimokuAnalysisSnapshot } from "@/spidertrend-ichimoku/types";
import type { FactValue } from "./ruleEngine";
import { evaluateStrategyScript, type StrategyScript } from "./strategyScript";

interface SmartChecklistPanelProps {
  rsi: number | null;
  macd: number | null;
  recentVolume?: number;
  averageVolume?: number;
  premium?: { lastFundingRate: number };
  openInterest?: { openInterest: number };
  ichimokuSnapshot: IchimokuAnalysisSnapshot | null;
}

const CORE_CHECKLIST_SCRIPT: StrategyScript = {
  version: 1,
  id: "core-setup-quality",
  name: "Core setup quality",
  description: "Đánh giá độ sạch và độ rõ của setup trên dữ liệu nến đã đóng.",
  mode: "WEIGHTED",
  entrySide: "BOTH",
  timeframePolicy: "MULTI_TIMEFRAME",
  minScore: 0.72,
  minCoverage: 0.65,
  conditions: [
    {
      id: "market-data",
      label: "Dữ liệu động lượng đã đủ",
      fact: "marketDataReady",
      operator: "EQ",
      value: true,
      required: true,
      weight: 2,
      detail: "RSI và động lượng phải có dữ liệu trước khi đánh giá setup.",
    },
    {
      id: "engine-data",
      label: "Engine có dữ liệu sạch",
      fact: "engineDataReady",
      operator: "EQ",
      value: true,
      required: true,
      weight: 2,
      detail: "Chỉ dùng snapshot đã đủ dữ liệu Ichimoku và cấu trúc.",
    },
    {
      id: "confidence",
      label: "Tín hiệu đủ rõ",
      fact: "confidence",
      operator: "GTE",
      value: 55,
      weight: 2,
      detail: "Ngưỡng này đo độ rõ của engine, không phải xác suất thắng.",
    },
    {
      id: "mtf",
      label: "Có xác nhận nhiều khung",
      fact: "mtfCoverage",
      operator: "GTE",
      value: 1,
      weight: 1.5,
      detail: "Có ít nhất một khung phụ hợp lệ để tránh nhìn một khung duy nhất.",
    },
    {
      id: "active-rules",
      label: "Có điều kiện kỹ thuật đang hoạt động",
      fact: "activeRules",
      operator: "GTE",
      value: 1,
      weight: 1.5,
      detail: "Ít nhất một rule đã kích hoạt hoặc đang active trên nến đóng.",
    },
    {
      id: "volume",
      label: "Thanh khoản không quá yếu",
      fact: "volumeRatio",
      operator: "GTE",
      value: 0.6,
      weight: 1,
      detail: "Khối lượng gần nhất tối thiểu khoảng 60% mức trung bình khi dữ liệu có sẵn.",
    },
    {
      id: "funding",
      label: "Funding chưa quá cực đoan",
      fact: "fundingAbs",
      operator: "LTE",
      value: 0.002,
      weight: 1,
      detail: "Funding tuyệt đối dưới 0,20% giúp tránh trạng thái đòn bẩy quá lệch.",
    },
  ],
};

function formatActual(value: FactValue, fact: string) {
  if (value === undefined || value === null) return "Chưa có dữ liệu";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "string") return value;
  if (fact === "fundingAbs") return `${(value * 100).toFixed(4)}%`;
  if (fact === "volumeRatio") return `${Math.round(value * 100)}% mức TB`;
  if (fact === "confidence") return `${Math.round(value)}/100`;
  return String(Math.round(value * 100) / 100);
}

function stateStyle(state: "PASS" | "FAIL" | "UNKNOWN") {
  if (state === "PASS") return { dot: "bg-[#0ecb81]", text: "text-[#0ecb81]", label: "Đạt" };
  if (state === "FAIL") return { dot: "bg-[#f6465d]", text: "text-[#f6465d]", label: "Chưa đạt" };
  return { dot: "bg-[#5e6673]", text: "text-[#848e9c]", label: "Thiếu dữ liệu" };
}

function directionLabel(snapshot: IchimokuAnalysisSnapshot | null) {
  if (!snapshot) return { label: "Chưa xác định", className: "text-[#848e9c]" };
  if (snapshot.bias === "BULLISH") return { label: "Nghiêng tăng", className: "text-[#0ecb81]" };
  if (snapshot.bias === "BEARISH") return { label: "Nghiêng giảm", className: "text-[#f6465d]" };
  return { label: "Cân bằng", className: "text-[#fcd535]" };
}

export default function SmartChecklistPanel({
  rsi,
  macd,
  recentVolume,
  averageVolume,
  premium,
  openInterest,
  ichimokuSnapshot,
}: SmartChecklistPanelProps) {
  const evaluation = useMemo(() => {
    const volumeRatio = recentVolume !== undefined && averageVolume !== undefined && averageVolume > 0
      ? recentVolume / averageVolume
      : undefined;
    const activeRules = ichimokuSnapshot?.activeRules?.filter(
      (rule) => !rule.provisional && (rule.state === "TRIGGERED" || rule.state === "ACTIVE"),
    ).length;
    const dataQuality = ichimokuSnapshot?.dataQuality;
    const facts = {
      marketDataReady: rsi !== null && macd !== null,
      engineDataReady: dataQuality
        ? dataQuality.ichimokuReady && dataQuality.structureReady
        : undefined,
      confidence: ichimokuSnapshot?.confidenceScore,
      mtfCoverage: ichimokuSnapshot?.timeframeContext?.length,
      activeRules,
      volumeRatio,
      fundingAbs: premium ? Math.abs(premium.lastFundingRate) : undefined,
      openInterestKnown: openInterest ? Number.isFinite(openInterest.openInterest) : undefined,
    };

    return evaluateStrategyScript(CORE_CHECKLIST_SCRIPT, facts);
  }, [averageVolume, ichimokuSnapshot, macd, openInterest, premium, recentVolume, rsi]);

  const direction = directionLabel(ichimokuSnapshot);
  const score = Math.round(evaluation.score * 100);
  const coverage = Math.round(evaluation.coverage * 100);

  return (
    <details className="group border border-[#2b3139] bg-[#181a20]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 text-xs font-medium text-[#b7bdc6] hover:bg-[#1e2329]">
        <span className="flex min-w-0 items-center gap-2">
          <span>Checklist setup</span>
          <span className={`rounded-[3px] px-1.5 py-0.5 text-[9px] font-semibold ${evaluation.ready ? "bg-[#13362d] text-[#0ecb81]" : "bg-[#2b3139] text-[#848e9c]"}`}>
            {evaluation.ready ? "ĐỦ ĐIỀU KIỆN" : "CẦN CHỜ"}
          </span>
        </span>
        <span className="flex items-center gap-3">
          <span className={`hidden text-[10px] sm:inline ${direction.className}`}>{direction.label}</span>
          <span aria-hidden="true" className="text-base text-[#5e6673] transition-transform group-open:rotate-45">+</span>
        </span>
      </summary>

      <div className="border-t border-[#2b3139] px-3 py-3">
        <div className="grid grid-cols-3 overflow-hidden rounded-[5px] border border-[#2b3139] bg-[#111318]">
          <div className="p-2.5">
            <p className="text-[9px] text-[#5e6673]">Chất lượng</p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-[#eaecef]">{score}%</p>
          </div>
          <div className="border-l border-[#2b3139] p-2.5">
            <p className="text-[9px] text-[#5e6673]">Dữ liệu phủ</p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-[#eaecef]">{coverage}%</p>
          </div>
          <div className="border-l border-[#2b3139] p-2.5">
            <p className="text-[9px] text-[#5e6673]">Hướng chính</p>
            <p className={`mt-0.5 text-xs font-semibold ${direction.className}`}>{direction.label}</p>
          </div>
        </div>

        <div className="mt-3 divide-y divide-[#2b3139] border-y border-[#2b3139]">
          {evaluation.items.map((item) => {
            const style = stateStyle(item.state);
            return (
              <div key={item.condition.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} />
                    <p className="text-[11px] font-medium text-[#eaecef]">{item.condition.label}</p>
                  </div>
                  {item.condition.detail && <p className="mt-1 pl-3.5 text-[9px] leading-4 text-[#5e6673]">{item.condition.detail}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className={`text-[9px] font-semibold ${style.text}`}>{style.label}</p>
                  <p className="mt-0.5 font-mono text-[9px] text-[#848e9c]">{formatActual(item.actual, item.condition.fact)}</p>
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-2 text-[9px] leading-4 text-[#5e6673]">
          Checklist chỉ kiểm tra độ sạch và độ rõ của setup trên dữ liệu đã đóng; không thay thế tín hiệu Long/Short hay xác suất thắng.
        </p>
      </div>
    </details>
  );
}
