import { useMemo, useState } from "react";
import type { AlertRule } from "@/sidekick-platform/dsl";
import type { FourTabAnalysisSnapshot, LevelCluster, ScenarioTabSnapshot } from "@/integration/four-tab-snapshot-v2";
import { buildTradePlanView, type TradePlanDemoPrefill, type TradePlanHistoryEvent } from "@/features/trade-plan/planViewModel";
import type { PersistedTradePlanEvent } from "@/backend/tradePlanHistoryRepository";
import type { TradePlanHistoryStorage } from "@/features/trade-plan/useTradePlanHistory";
import SmartChecklistStrategyPanel from "@/features/strategy/SmartChecklistStrategyPanel";
import AnalysisStatusBadge from "./AnalysisStatusBadge";
import AnalysisTabStrip from "./AnalysisTabStrip";
import type { CompactAnalysisTabId } from "./analysis-tab-model";
import NoTradeRationale from "./NoTradeRationale";

interface Props {
  activeTab: CompactAnalysisTabId;
  onTabChange: (tab: CompactAnalysisTabId) => void;
  snapshot: FourTabAnalysisSnapshot | null;
  error?: Error | null;
  timeframe: string;
  currentPrice?: number;
  pricePrecision?: number;
  history?: readonly PersistedTradePlanEvent[];
  historyStorage?: TradePlanHistoryStorage;
  onOpenChart?: (tab: CompactAnalysisTabId) => void;
  onCreateAlert?: (definition: AlertRule, name: string) => Promise<void> | void;
  onOpenFutures?: (prefill: TradePlanDemoPrefill) => void;
}

const tabLabels: Readonly<Record<CompactAnalysisTabId, string>> = {
  trend: "Xu hướng",
  price: "Mức giá",
  flow: "Dòng tiền",
  scenario: "Kịch bản",
};

const stateLabels: Readonly<Record<ScenarioTabSnapshot["state"], string>> = {
  WAIT: "Chờ dữ liệu",
  WATCH: "Đang theo dõi",
  FORMING: "Đang hình thành",
  CONFIRMED: "Đã xác nhận",
  RETESTING: "Đang retest",
  REACTION_CONFIRMED: "Phản ứng xác nhận",
  WEAKENING: "Đang yếu đi",
  INVALIDATED: "Đã vô hiệu",
  NO_TRADE: "Chưa có lệnh",
};

function price(value: number | undefined, digits = 2): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: Math.min(digits, 8),
    maximumFractionDigits: Math.min(digits, 8),
  });
}

function zone(cluster: LevelCluster | undefined, digits: number): string {
  return cluster ? `${price(cluster.zone.low, digits)} – ${price(cluster.zone.high, digits)}` : "Chưa có";
}

function direction(value: "BULLISH" | "BEARISH" | "NEUTRAL"): string {
  return value === "BULLISH" ? "Long" : value === "BEARISH" ? "Short" : "Chờ";
}

function tone(value: "BULLISH" | "BEARISH" | "NEUTRAL"): string {
  return value === "BULLISH" ? "text-[#0ecb81]" : value === "BEARISH" ? "text-[#f6465d]" : "text-[#fcd535]";
}

function sourceText(cluster: LevelCluster | undefined): string {
  return cluster ? `${cluster.independentSourceCount} nguồn độc lập` : "Chưa có nguồn";
}

function asOfText(timestamp: number): string {
  return new Date(timestamp).toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function AnalysisTiming({ snapshot }: { snapshot: FourTabAnalysisSnapshot }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#2b3139] pb-2 text-[9px] leading-4 text-[#5e6673]">
      <p role="status">Góc nhìn này được cập nhật theo dữ liệu thị trường gần nhất · mốc phân tích lúc {asOfText(snapshot.asOfCloseTime)}. Giá trên biểu đồ là giá đang chạy.</p>
    </div>
  );
}

function Lifecycle({ state }: { state: ScenarioTabSnapshot["state"] }) {
  const index = state === "FORMING" ? 1 : state === "CONFIRMED" ? 2 : state === "RETESTING" ? 3 : state === "REACTION_CONFIRMED" ? 4 : 0;
  const labels = ["Theo dõi", "Hình thành", "Xác nhận", "Retest", "Phản ứng"];
  const invalid = state === "INVALIDATED";
  return (
    <ol aria-label="Tiến trình kịch bản" className="mt-4 grid grid-cols-5 gap-1.5">
      {labels.map((label, itemIndex) => {
        const current = itemIndex === index;
        return (
          <li key={label} className="min-w-0">
            <span className={`block h-1.5 rounded-full ${invalid ? "bg-[#f6465d]" : itemIndex <= index ? "bg-[#0ecb81]" : "bg-[#2b3139]"}`} />
            <span className={`mt-1 block truncate text-[8px] ${current ? "font-medium text-[#eaecef]" : "text-[#5e6673]"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Metric({ label, value, detail, valueTone = "text-[#eaecef]" }: { label: string; value: string; detail?: string; valueTone?: string }) {
  return (
    <article className="min-w-0 border-l-2 border-[#2b3139] bg-[#0f1115] px-3 py-2.5">
      <p className="text-[9px] text-[#5e6673]">{label}</p>
      <strong className={`mt-1 block break-words font-mono text-[11px] tabular-nums ${valueTone}`}>{value}</strong>
      {detail && <p className="mt-1 text-[8px] text-[#5e6673]">{detail}</p>}
    </article>
  );
}

function Checklist({ items }: { items: readonly (readonly [boolean, string])[] }) {
  const completeCount = items.filter(([complete]) => complete).length;
  return (
    <details className="group rounded-[6px] border border-[#2b3139] bg-[#0f1115]">
      <summary className="ui-pressable flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 px-3 text-[10px] text-[#848e9c]">
        <span>Điều kiện cấu trúc</span>
        <span className="font-mono text-[#b7bdc6]">{completeCount}/{items.length}</span>
      </summary>
      <ul className="grid gap-2 border-t border-[#2b3139] p-3 text-[10px] sm:grid-cols-2">
        {items.map(([complete, label]) => (
          <li key={label} className="flex items-center gap-2">
            <span aria-hidden="true" className={`grid h-4 w-4 shrink-0 place-items-center rounded-full text-[9px] ${complete ? "bg-[#0ecb81] text-[#111318]" : "bg-[#2b3139] text-[#848e9c]"}`}>{complete ? "✓" : "·"}</span>
            <span className={complete ? "text-[#b7bdc6]" : "text-[#5e6673]"}>{label}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function TrendTab({ snapshot, digits }: { snapshot: FourTabAnalysisSnapshot; digits: number }) {
  const structure = snapshot.directionStructure;
  const eventLabel = structure.latestEvent === "BOS_CONFIRMED" ? "BOS" : structure.latestEvent === "CHOCH_CONFIRMED" ? "CHOCH" : "Chưa có BOS/CHOCH";
  return (
    <div className="space-y-3">
      <section className="rounded-[7px] border border-[#2b3139] bg-[#111318] p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">Bias hiện tại</p>
            <strong className={`mt-1 block text-2xl font-semibold ${tone(structure.direction)}`}>{direction(structure.direction)}</strong>
          </div>
          <span className="rounded-full border border-[#2b3139] bg-[#181a20] px-2 py-1 text-[9px] text-[#b7bdc6]">{eventLabel}</span>
        </div>
        <p className="mt-2 text-xs leading-5 text-[#b7bdc6]">{structure.reason}</p>
      </section>
      <div className="grid grid-cols-2 gap-2">
        <Metric label="Mốc giữ cấu trúc" value={structure.protectedLevel ? `${price(structure.protectedLevel.low, digits)} – ${price(structure.protectedLevel.high, digits)}` : "Chưa có"} />
        <Metric label="Mốc bỏ cấu trúc" value={structure.invalidation ? `${price(structure.invalidation.low, digits)} – ${price(structure.invalidation.high, digits)}` : "Chưa có"} valueTone="text-[#f6465d]" />
      </div>
      <Checklist items={[
        [structure.direction !== "NEUTRAL", "Bias có hướng rõ"],
        [Boolean(structure.latestEvent), "Có BOS hoặc CHOCH đã xác nhận"],
        [Boolean(structure.protectedLevel), "Có mốc giữ cấu trúc"],
        [Boolean(structure.invalidation), "Có mốc vô hiệu rõ ràng"],
      ]} />
    </div>
  );
}

function PriceTab({ snapshot, currentPrice, digits }: { snapshot: FourTabAnalysisSnapshot; currentPrice?: number; digits: number }) {
  const plan = buildTradePlanView(snapshot, currentPrice);
  const rows = [
    ...(plan.currentPrice !== undefined ? [{ id: "current", label: "Giá hiện tại", value: plan.currentPrice, detail: "Giá đang chạy" }] : []),
    ...(plan.entry ? [{ id: "entry", label: "Entry", value: plan.entry.price, detail: `${price(plan.entry.low, digits)} – ${price(plan.entry.high, digits)}` }] : []),
    ...(plan.stop ? [{ id: "stop", label: "SL", value: plan.stop.price, detail: `${price(plan.stop.low, digits)} – ${price(plan.stop.high, digits)}` }] : []),
    ...plan.targets.map((target) => ({ id: target.id, label: target.label, value: target.price, detail: `R:R ${target.rewardRisk?.toFixed(2) ?? "—"}` })),
  ];

  return (
    <div className="space-y-3">
      <section className="overflow-hidden rounded-[7px] border border-[#2b3139] bg-[#111318]">
        <div className="flex items-start justify-between gap-3 border-b border-[#2b3139] px-3.5 py-3">
          <div>
            <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">Ladder kế hoạch</p>
            <p className="mt-1 text-[10px] text-[#848e9c]">Entry → SL → mục tiêu, theo đúng route engine.</p>
          </div>
          {plan.distanceToEntryPercent !== undefined && <span className="shrink-0 rounded-full bg-[#3d3215] px-2 py-1 font-mono text-[9px] text-[#fcd535]">cách Entry {plan.distanceToEntryPercent.toFixed(2)}%</span>}
        </div>
        {rows.length ? (
          <ol className="divide-y divide-[#222831]">
            {rows.map((row) => {
              const stop = row.label === "SL";
              const target = row.label.startsWith("TP");
              return (
                <li key={row.id} className={`grid grid-cols-[4.5rem_1fr_auto] items-center gap-2 px-3.5 py-2.5 text-xs ${stop ? "bg-[#321d23]/35" : target ? "bg-[#11261f]/25" : ""}`}>
                  <span className={stop ? "font-medium text-[#f6465d]" : target ? "font-medium text-[#0ecb81]" : row.label === "Entry" ? "font-medium text-[#fcd535]" : "text-[#b7bdc6]"}>{row.label}</span>
                  <span className="truncate text-[9px] text-[#5e6673]">{row.detail}</span>
                  <strong className="font-mono tabular-nums text-[#eaecef]">{price(row.value, digits)}</strong>
                </li>
              );
            })}
          </ol>
        ) : <p className="m-3 rounded-[4px] border border-dashed border-[#2b3139] p-3 text-xs text-[#848e9c]">{plan.reason}</p>}
      </section>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Metric label="Vùng chờ" value={zone(snapshot.priceMap.checkpoint, digits)} detail={sourceText(snapshot.priceMap.checkpoint)} />
        <Metric label="Mục tiêu gần" value={zone(snapshot.priceMap.targetX, digits)} detail={sourceText(snapshot.priceMap.targetX)} valueTone="text-[#0ecb81]" />
        <Metric label="Vùng cản" value={`${snapshot.priceMap.obstacleCount ?? 0} vùng`} />
      </div>
    </div>
  );
}

function FlowTab({ snapshot, digits }: { snapshot: FourTabAnalysisSnapshot; digits: number }) {
  const flow = snapshot.participationLiquidity;
  const label = flow.label === "STRONG" ? "Mạnh" : flow.label === "MODERATE" ? "Trung bình" : flow.label === "WEAK" ? "Yếu" : flow.label === "DISABLED" ? "Đã tắt" : "Chưa đủ";
  const strength = flow.label === "STRONG" ? 100 : flow.label === "MODERATE" ? 62 : flow.label === "WEAK" ? 30 : 0;
  const strengthTone = flow.label === "STRONG" ? "bg-[#0ecb81]" : flow.label === "WEAK" ? "bg-[#f6465d]" : "bg-[#fcd535]";
  return (
    <div className="space-y-3">
      <section className="rounded-[7px] border border-[#2b3139] bg-[#111318] p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">Sức tham gia</p>
            <strong className={`mt-1 block text-2xl font-semibold ${flow.label === "STRONG" ? "text-[#0ecb81]" : flow.label === "WEAK" ? "text-[#f6465d]" : "text-[#fcd535]"}`}>{label}</strong>
          </div>
          <span className="rounded-full border border-[#2b3139] bg-[#181a20] px-2 py-1 text-[9px] text-[#b7bdc6]">Breakout {flow.breakoutQuality ?? "—"}</span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#2b3139]" aria-hidden="true"><div className={`h-full rounded-full ${strengthTone}`} style={{ width: `${strength}%` }} /></div>
        <p className="mt-2 text-xs leading-5 text-[#b7bdc6]">{flow.reason}</p>
      </section>
      <div className="grid grid-cols-2 gap-2">
        <Metric label="POC" value={flow.poc ? `${price(flow.poc.low, digits)} – ${price(flow.poc.high, digits)}` : "Chưa có"} />
        <Metric label="Liquidity zone" value={flow.liquidityZones?.length ? `${flow.liquidityZones.length} vùng` : "Chưa có"} />
        <Metric label="Liquidity sweep" value={flow.sweepCount === undefined ? "Chưa đo được" : `${flow.sweepCount} lần`} />
        <Metric label="Breakout" value={flow.breakoutQuality ?? "Chưa đo được"} />
      </div>
      {(flow.partial || snapshot.dataCoverage?.missingTimeframes.length) && <p role="status" className="rounded-[4px] border border-[#5b4819] bg-[#3d3215] px-3 py-2 text-[10px] leading-4 text-[#fcd535]">Dòng tiền/MTF chưa đủ: {snapshot.dataCoverage?.missingTimeframes.join(", ") || "nguồn volume đang thiếu"}. Không dùng phần này như xác nhận độc lập.</p>}
    </div>
  );
}

interface ScenarioTabProps {
  snapshot: FourTabAnalysisSnapshot;
  currentPrice?: number;
  digits: number;
  history?: readonly PersistedTradePlanEvent[];
  historyStorage?: TradePlanHistoryStorage;
  onOpenChart?: (tab: CompactAnalysisTabId) => void;
  onCreateAlert?: (definition: AlertRule, name: string) => Promise<void> | void;
  onOpenFutures?: (prefill: TradePlanDemoPrefill) => void;
}

function ScenarioTab({ snapshot, currentPrice, digits, history = [], historyStorage = "LOADING", onOpenChart, onCreateAlert, onOpenFutures }: ScenarioTabProps) {
  const plan = buildTradePlanView(snapshot, currentPrice);
  const [confirmAlert, setConfirmAlert] = useState(false);
  const [alertState, setAlertState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const scenario = snapshot.decisionScenario;
  const alertRule = useMemo<AlertRule | undefined>(() => {
    if (!plan.actionable || !plan.entry || !plan.side) return undefined;
    return {
      symbol: snapshot.symbol.replace(/[^a-z0-9_]/giu, "").toUpperCase(),
      timeframe: snapshot.primaryTimeframe,
      conditions: [{ field: "CLOSE", operator: plan.side === "LONG" ? ">" : "<", value: plan.side === "LONG" ? plan.entry.high : plan.entry.low }],
      trigger: "bar_close",
    };
  }, [plan.actionable, plan.entry, plan.side, snapshot.primaryTimeframe, snapshot.symbol]);

  const makeAlert = async () => {
    if (!alertRule || !onCreateAlert) return;
    setAlertState("saving");
    try {
      await onCreateAlert(alertRule, `${snapshot.symbol} ${snapshot.primaryTimeframe} ${plan.side} Entry`);
      setAlertState("saved");
      setConfirmAlert(false);
    } catch {
      setAlertState("error");
    }
  };

  return (
    <div className="space-y-3">
      <section className="rounded-[7px] border border-[#2b3139] bg-[#111318] p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">Kịch bản chính</p>
            <strong className={`mt-1 block text-xl font-semibold ${tone(scenario.direction)}`}>{direction(scenario.direction)} · {stateLabels[scenario.state]}</strong>
          </div>
          <span className="rounded-full border border-[#2b3139] bg-[#181a20] px-2 py-1 text-[9px] text-[#b7bdc6]">Tin cậy {scenario.confidence}</span>
        </div>
        <Lifecycle state={scenario.state} />
        <p className="mt-3 text-xs leading-5 text-[#b7bdc6]">{plan.reason}</p>
        {scenario.trigger && <p className="mt-2 border-l-2 border-[#fcd535] pl-2 text-[10px] leading-4 text-[#fcd535]">Xác nhận: {scenario.trigger}</p>}
      </section>

      {plan.alternative && (
        <details className="group rounded-[6px] border border-[#2b3139] bg-[#0f1115]">
          <summary className="ui-pressable flex min-h-10 cursor-pointer list-none items-center justify-between px-3 text-[10px] text-[#848e9c]">
            <span>Kịch bản ngược</span><span aria-hidden="true" className="text-[#5e6673] group-open:rotate-45">+</span>
          </summary>
          <div className="border-t border-[#2b3139] p-3">
            <strong className={`text-xs ${tone(plan.alternative.direction)}`}>{direction(plan.alternative.direction)}</strong>
            <p className="mt-1 text-[10px] leading-4 text-[#848e9c]">{plan.alternative.reason}</p>
          </div>
        </details>
      )}

      {(scenario.weakeningReason || scenario.invalidationReason) && <section className="rounded-[5px] border border-[#522931] bg-[#321d23] p-3 text-[10px] text-[#f6a0ad]"><strong>{scenario.invalidationReason ? "Lý do vô hiệu" : "Dấu hiệu yếu đi"}</strong><p className="mt-1">{scenario.invalidationReason ?? scenario.weakeningReason}</p></section>}

      <SmartChecklistStrategyPanel snapshot={snapshot} />

      {plan.actionable && plan.entry && plan.stop && plan.targets[0] && (
        <section className="rounded-[7px] border border-[#3c4b44] bg-[#11261f] p-3">
          <button type="button" onClick={() => onOpenFutures?.({ id: plan.event.eventKey, side: plan.side!, entryPrice: plan.entry!.price, takeProfit: plan.targets[0]!.price, stopLoss: plan.stop!.price })} disabled={!onOpenFutures} className="ui-pressable w-full rounded-[4px] bg-[#fcd535] px-3 py-2.5 text-[11px] font-semibold text-[#181a20] disabled:cursor-not-allowed disabled:opacity-50">Mở Futures Demo</button>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onOpenChart?.("scenario")} className="ui-pressable rounded-[4px] border border-[#4d6f5c] px-3 py-2 text-[10px] font-medium text-[#d5f5e3]">Xem trên chart</button>
            <button type="button" onClick={() => setConfirmAlert(true)} disabled={!onCreateAlert} className="ui-pressable rounded-[4px] border border-[#4d6f5c] px-3 py-2 text-[10px] font-medium text-[#d5f5e3] disabled:cursor-not-allowed disabled:opacity-50">Tạo alert</button>
          </div>
          {alertState === "saved" && <p role="status" className="mt-2 text-[10px] text-[#0ecb81]">Đã lưu alert. Alert chỉ kích hoạt khi nến đóng qua Entry.</p>}
          {alertState === "error" && <p role="alert" className="mt-2 text-[10px] text-[#f6465d]">Chưa lưu được alert. Kiểm tra phiên đăng nhập rồi thử lại.</p>}
        </section>
      )}

      {confirmAlert && alertRule && (
        <div role="dialog" aria-modal="true" aria-label="Xác nhận tạo alert" className="rounded-[6px] border border-[#fcd535] bg-[#181a20] p-3 shadow-xl">
          <p className="text-xs font-semibold text-[#eaecef]">Tạo alert nến đóng</p>
          <p className="mt-1 text-[10px] leading-4 text-[#b7bdc6]">{plan.side === "LONG" ? "Long: nến đóng trên" : "Short: nến đóng dưới"} {price(alertRule.conditions[0].value, digits)}. Chỉ lưu rule, không đặt lệnh.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmAlert(false)} className="ui-pressable px-3 py-2 text-[10px] text-[#b7bdc6]">Hủy</button>
            <button type="button" onClick={() => void makeAlert()} disabled={alertState === "saving"} className="ui-pressable rounded-[3px] bg-[#fcd535] px-3 py-2 text-[10px] font-semibold text-[#181a20]">{alertState === "saving" ? "Đang lưu…" : "Xác nhận lưu alert"}</button>
          </div>
        </div>
      )}

      <History events={history} storage={historyStorage} digits={digits} />
    </div>
  );
}

function History({ events, storage, digits }: { events: readonly PersistedTradePlanEvent[]; storage: TradePlanHistoryStorage; digits: number }) {
  const storageLabel = storage === "CLOUD" ? "đã lưu Supabase" : storage === "LOCAL" ? "đang lưu cục bộ" : "đang tải";
  return (
    <details className="group rounded-[6px] border border-[#2b3139] bg-[#0f1115]">
      <summary className="ui-pressable flex cursor-pointer list-none items-center justify-between px-3 py-3 text-xs text-[#b7bdc6]">Lịch sử kế hoạch <span className="text-[9px] text-[#5e6673]">{events.length}/30 · {storageLabel}</span></summary>
      <div className="space-y-2 border-t border-[#2b3139] p-3">{events.length ? events.map((event) => <HistoryItem key={event.eventKey} event={event} digits={digits} />) : <p className="text-[10px] text-[#5e6673]">Chưa có thay đổi route hoặc lifecycle để lưu.</p>}</div>
    </details>
  );
}

function HistoryItem({ event, digits }: { event: TradePlanHistoryEvent; digits: number }) {
  const date = event.asOfCloseTime ? new Date(event.asOfCloseTime).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "—";
  const route = event.entry && event.stop && event.targets[0] ? `${price(event.entry.price, digits)} / ${price(event.stop.price, digits)} / ${price(event.targets[0].price, digits)}` : "chờ route hợp lệ";
  return <article className="rounded-[4px] border border-[#2b3139] px-2.5 py-2"><div className="flex items-center justify-between gap-2"><strong className="text-[10px] text-[#eaecef]">{event.symbol} · {event.timeframe} · {stateLabels[event.state]}</strong><span className="text-[8px] text-[#5e6673]">{date}</span></div><p className="mt-1 font-mono text-[9px] text-[#848e9c]">Entry / SL / TP1: {route}</p></article>;
}

export default function FourTabAnalysisPanel({ activeTab, onTabChange, snapshot, error, timeframe, currentPrice, pricePrecision = 2, history, historyStorage, onOpenChart, onCreateAlert, onOpenFutures }: Props) {
  if (!snapshot) {
    return (
      <section className="p-4">
        <AnalysisTabStrip activeTab={activeTab} onTabChange={onTabChange} />
        <div className="py-10 text-center">
          <AnalysisStatusBadge snapshot={null} error={error} />
          <p className="mt-3 text-xs text-[#848e9c]">Đang đồng bộ góc nhìn mức giá…</p>
        </div>
      </section>
    );
  }

  const tab = activeTab;
  return (
    <section className="p-3 sm:p-4">
      <AnalysisTabStrip activeTab={activeTab} onTabChange={onTabChange} />
      <div role="tabpanel" data-analysis-tab={tab} aria-label={tabLabels[tab]} className="mt-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <AnalysisStatusBadge snapshot={snapshot} error={error} />
          <span className="text-[9px] text-[#5e6673]">{snapshot.symbol} · {timeframe}</span>
        </div>
        <AnalysisTiming snapshot={snapshot} />
        {tab === "trend" && <TrendTab snapshot={snapshot} digits={pricePrecision} />}
        {tab === "price" && <PriceTab snapshot={snapshot} currentPrice={currentPrice} digits={pricePrecision} />}
        {tab === "flow" && <FlowTab snapshot={snapshot} digits={pricePrecision} />}
        {tab === "scenario" && <ScenarioTab snapshot={snapshot} currentPrice={currentPrice} digits={pricePrecision} history={history} historyStorage={historyStorage} onOpenChart={onOpenChart} onCreateAlert={onCreateAlert} onOpenFutures={onOpenFutures} />}
      </div>
      <NoTradeRationale snapshot={snapshot} />
    </section>
  );
}
