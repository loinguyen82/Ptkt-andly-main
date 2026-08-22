import { useEffect, useState, type ReactNode } from "react";
import {
  BarChart3,
  ChevronDown,
  Database,
  GitBranch,
  KeyRound,
  Layers3,
  Mail,
  Settings2,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { ensureSupabaseSession, supabase, supabaseConfigured } from "@/backend/supabaseClient";
import { sidekickCredentialConfigured } from "@/backend/sidekickCredentialRepository";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import type { AutoFibSnapshot } from "@/auto-fib";
import type { FibConfluenceEvaluation } from "@/confluence";
import type { AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import type { Timeframe } from "@/data/tradingData";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { DailyPivotRecord, PivotIndicatorSettings } from "@/pivot-engine";
import type { PresentationSettings } from "@/presentation/presentation-settings";
import { SIDEKICK_MODEL_OPTIONS, sidekickModelOption, type SidekickModelId } from "@/sidekick/model-catalog";
import type { TrendlineUiSettings } from "@/trendlineSettings";
import AnalysisSourceSettingsPanel from "./AnalysisSourceSettingsPanel";
import AnalysisSourceSummary from "./AnalysisSourceSummary";
import ApiKeyDialog from "./ApiKeyDialog";
import AutoFibSettingsPanel from "./AutoFibSettingsPanel";
import CalibrationSummaryPanel from "./CalibrationSummaryPanel";
import FourTabDiagnostics from "./FourTabDiagnostics";
import PivotSettingsPanel from "./PivotSettingsPanel";
import TrendlineSettingsPanel from "./TrendlineSettingsPanel";
import WalkForwardCalibrationPanel from "./WalkForwardCalibrationPanel";

const displayModes = [
  { mode: "HIGHLIGHT", label: "Làm nổi bật", description: "Nhấn mạnh vùng liên quan đến kế hoạch đang xem." },
  { mode: "MINIMAL", label: "Gọn", description: "Giảm các lớp phụ để biểu đồ dễ đọc hơn." },
  { mode: "TEXT_ONLY", label: "Chỉ chữ", description: "Giữ giải thích, không thêm lớp tự động lên biểu đồ." },
] as const;

interface SettingsGroupProps {
  title: string;
  description: string;
  icon: LucideIcon;
  children: ReactNode;
  defaultOpen?: boolean;
}

function SettingsGroup({ title, description, icon: Icon, children, defaultOpen = false }: SettingsGroupProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group overflow-hidden rounded-[5px] border border-[#2b3139] bg-[#111318]">
      <summary className="ui-pressable flex min-h-14 cursor-pointer list-none items-center gap-3 px-3 py-2.5 hover:bg-[#181a20] sm:px-4">
        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[4px] border border-[#2b3139] bg-[#181a20] text-[#fcd535]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-[#eaecef]">{title}</span>
          <span className="mt-0.5 block text-[10px] leading-4 text-[#5e6673]">{description}</span>
        </span>
        <ChevronDown className="h-4 w-4 flex-none text-[#5e6673] transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="ui-panel-enter border-t border-[#2b3139] bg-[#0b0e11] p-3 sm:p-4">{children}</div>
    </details>
  );
}

function SupabaseAccountPanel() {
  const [connected, setConnected] = useState(false);
  const [checking, setChecking] = useState(true);
  const [keyStored, setKeyStored] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    void ensureSupabaseSession().then(async (session) => {
      if (!active) return;
      setConnected(Boolean(session)); setChecking(false);
      if (session) setKeyStored(await sidekickCredentialConfigured());
    });
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => { if (active) { setConnected(Boolean(session)); setChecking(false); } }).data.subscription;
    return () => { active = false; subscription?.unsubscribe(); };
  }, []);

  if (!supabaseConfigured) return <p className="rounded-[4px] border border-[#4b421f] bg-[#3d3215]/30 p-3 text-[10px] leading-4 text-[#fcd535]">Supabase chưa được cấu hình cho bản deploy này.</p>;

  return <div className={`rounded-[4px] border p-3 ${connected ? "border-[#0ecb81]/35 bg-[#163b32]/35" : "border-[#4b421f] bg-[#3d3215]/30"}`}>
    <p className={`text-xs font-medium ${connected ? "text-[#0ecb81]" : "text-[#fcd535]"}`}>{checking ? "Đang nối Supabase…" : connected ? "Đã nối Supabase tự động" : "Chưa nối được Supabase"}</p>
    <p className="mt-1 text-[10px] leading-4 text-[#848e9c]">Không cần đăng ký hay nhập mật khẩu. Trình duyệt này dùng một phiên riêng để lưu Sidekick, key Vault và Futures demo.</p>
    {connected && <p className={`mt-2 text-[10px] font-medium ${keyStored ? "text-[#0ecb81]" : "text-[#fcd535]"}`}>{keyStored ? "API key Sidekick đã có trong Vault." : keyStored === false ? "Vault chưa có API key Sidekick — hãy nhập và lưu key một lần." : "Đang kiểm tra key trong Vault…"}</p>}
    {!connected && !checking && <button type="button" onClick={() => { setChecking(true); void ensureSupabaseSession().then((session) => { setConnected(Boolean(session)); setChecking(false); }); }} className="ui-pressable mt-2 min-h-8 rounded-[3px] border border-[#4b421f] px-3 text-[10px] font-medium text-[#fcd535]">Thử nối lại</button>}
  </div>;
}

export interface SettingsTabProps {
  chartMode: "simple" | "full";
  onChartModeChange: (mode: "simple" | "full") => void;
  presentationSettings: PresentationSettings;
  onPresentationSettingsChange: (settings: PresentationSettings) => void;
  analysisSources: AnalysisSourceSettings;
  onAnalysisSourcesChange: (settings: AnalysisSourceSettings) => void;
  autoFibSnapshot: AutoFibSnapshot | null;
  fibEvaluation: FibConfluenceEvaluation | null;
  fibDisplayMode: "confluence-only" | "all-levels";
  onFibDisplayModeChange: (mode: "confluence-only" | "all-levels") => void;
  trendlineSettings: TrendlineUiSettings;
  onTrendlineSettingsChange: (settings: TrendlineUiSettings) => void;
  onResetTrendlineSettings: () => void;
  pivotSettings: PivotIndicatorSettings;
  onPivotSettingsChange: (settings: PivotIndicatorSettings) => void;
  currentPivotRecord?: DailyPivotRecord;
  analysisSnapshot: FourTabAnalysisSnapshot | null;
  contract: BinanceFuturesContract;
  symbol: string;
  timeframe: Timeframe;
  sidekickProviderKey: string;
  onSidekickProviderKeyChange: (key: string) => void;
  sidekickModel: SidekickModelId;
  onSidekickModelChange: (model: SidekickModelId) => void;
}

export default function SettingsTab({
  chartMode,
  onChartModeChange,
  presentationSettings,
  onPresentationSettingsChange,
  analysisSources,
  onAnalysisSourcesChange,
  autoFibSnapshot,
  fibEvaluation,
  fibDisplayMode,
  onFibDisplayModeChange,
  trendlineSettings,
  onTrendlineSettingsChange,
  onResetTrendlineSettings,
  pivotSettings,
  onPivotSettingsChange,
  currentPivotRecord,
  analysisSnapshot,
  contract,
  symbol,
  timeframe,
  sidekickProviderKey,
  onSidekickProviderKeyChange,
  sidekickModel,
  onSidekickModelChange,
}: SettingsTabProps) {
  const enabledSourceCount = Object.values(analysisSources).filter(Boolean).length;
  const selectedSidekickModel = sidekickModelOption(sidekickModel);
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [calibrationRevision, setCalibrationRevision] = useState(0);

  return (
    <section className="ui-panel-enter px-3 py-4 sm:px-4" aria-labelledby="settings-title">
      <div className="rounded-[5px] border border-[#4b421f] bg-[linear-gradient(135deg,rgba(61,50,21,0.55),rgba(24,26,32,0.9))] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[5px] bg-[#fcd535] text-[#181a20]">
              <Settings2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id="settings-title" className="text-sm font-semibold text-[#eaecef]">Cài đặt ứng dụng</h2>
              <p className="mt-1 max-w-2xl text-[10px] leading-4 text-[#848e9c]">Tất cả tùy chọn hiển thị và engine được quản lý tại một nơi. Thay đổi được áp dụng ngay lên biểu đồ và kế hoạch.</p>
            </div>
          </div>
          <span className="rounded-[3px] border border-[#0ecb81]/30 bg-[#163b32]/60 px-2 py-1 text-[9px] font-medium text-[#0ecb81]">Áp dụng ngay</span>
        </div>

        <dl className="mt-4 grid grid-cols-3 divide-x divide-[#4b421f] border-y border-[#4b421f] py-2.5 text-[10px]">
          <div className="px-2 sm:px-3">
            <dt className="text-[#5e6673]">Biểu đồ</dt>
            <dd className="mt-1 font-medium text-[#eaecef]">{chartMode === "simple" ? "Gọn" : "Đầy đủ"}</dd>
          </div>
          <div className="px-2 sm:px-3">
            <dt className="text-[#5e6673]">Nguồn đang dùng</dt>
            <dd className="mt-1 font-medium text-[#eaecef]">{enabledSourceCount}/5</dd>
          </div>
          <div className="px-2 sm:px-3">
            <dt className="text-[#5e6673]">Thị trường</dt>
            <dd className="mt-1 truncate font-mono font-medium text-[#eaecef]">{symbol} · {timeframe}</dd>
          </div>
        </dl>
      </div>

      <div className="mt-3 space-y-2.5">
        <SettingsGroup title="Supabase & đồng bộ" description="Tự động lưu Sidekick và Futures demo, không cần đăng ký." icon={Mail} defaultOpen>
          <SupabaseAccountPanel />
        </SettingsGroup>

        <SettingsGroup title="Hiển thị biểu đồ" description="Chọn mức chi tiết và cách làm nổi dữ liệu phân tích." icon={BarChart3} defaultOpen>
          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-[#5e6673]">Mức chi tiết</p>
            <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Độ chi tiết biểu đồ">
              {([
                { mode: "simple" as const, label: "Gọn", description: "Ưu tiên giá và các mốc quan trọng." },
                { mode: "full" as const, label: "Đầy đủ", description: "Hiện toàn bộ lớp phân tích đã bật." },
              ]).map((option) => {
                const active = chartMode === option.mode;
                return (
                  <button
                    key={option.mode}
                    type="button"
                    aria-label={option.label}
                    aria-pressed={active}
                    onClick={() => onChartModeChange(option.mode)}
                    className={`ui-pressable min-h-16 rounded-[4px] border p-3 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] ${active ? "border-[#fcd535] bg-[#3d3215]/50" : "border-[#2b3139] bg-[#181a20] hover:border-[#474d57]"}`}
                  >
                    <span className={`block text-xs font-semibold ${active ? "text-[#fcd535]" : "text-[#eaecef]"}`}>{option.label}</span>
                    <span className="mt-1 block text-[9px] leading-4 text-[#5e6673]">{option.description}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 border-t border-[#2b3139] pt-4">
            <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-[#5e6673]">Cách trình bày kế hoạch</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {displayModes.map(({ mode, label, description }) => {
                const active = presentationSettings.mode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-label={mode}
                    aria-pressed={active}
                    onClick={() => onPresentationSettingsChange({ ...presentationSettings, mode })}
                    className={`ui-pressable rounded-[4px] border px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] ${active ? "border-[#fcd535] bg-[#fcd535] text-[#181a20]" : "border-[#2b3139] bg-[#181a20] text-[#b7bdc6] hover:border-[#474d57]"}`}
                  >
                    <span className="block text-[10px] font-semibold">{label}</span>
                    <span className={`mt-1 block text-[9px] leading-4 ${active ? "text-[#181a20]/70" : "text-[#5e6673]"}`}>{description}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </SettingsGroup>

        <SettingsGroup title="Nguồn dùng để phân tích" description={`${enabledSourceCount}/5 nguồn đang tham gia vào kế hoạch và Sidekick.`} icon={Database} defaultOpen>
          <AnalysisSourceSettingsPanel value={analysisSources} onChange={onAnalysisSourcesChange} />
          <AnalysisSourceSummary sources={analysisSources} />
        </SettingsGroup>

        <SettingsGroup title="Các mốc theo nhịp giá" description="Điều chỉnh số lượng mốc tự động được đưa lên biểu đồ." icon={Layers3}>
          <AutoFibSettingsPanel snapshot={autoFibSnapshot} evaluation={fibEvaluation} displayMode={fibDisplayMode} onDisplayModeChange={onFibDisplayModeChange} />
        </SettingsGroup>

        <SettingsGroup title="Đường xu hướng" description="Chọn cách lấy giá, độ chọn lọc và số đường hiển thị." icon={GitBranch}>
          <TrendlineSettingsPanel settings={trendlineSettings} onChange={onTrendlineSettingsChange} onReset={onResetTrendlineSettings} />
        </SettingsGroup>

        <SettingsGroup title="Mốc giá trong ngày" description="Bật tắt từng vùng hỗ trợ, kháng cự và định dạng đường." icon={Layers3}>
          <PivotSettingsPanel settings={pivotSettings} onChange={onPivotSettingsChange} currentRecord={currentPivotRecord} />
        </SettingsGroup>

        <SettingsGroup title="Kết nối Sidekick" description="Chọn model VietAPI và quản lý API key dùng cho phần giải thích bằng AI." icon={KeyRound}>
          <div className="mb-3 rounded-[4px] border border-[#2b3139] bg-[#181a20] p-3">
            <label htmlFor="sidekick-model" className="text-[10px] font-medium uppercase tracking-[0.1em] text-[#848e9c]">Model Sidekick</label>
            <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(180px,0.7fr)] sm:items-center">
              <select
                id="sidekick-model"
                value={sidekickModel}
                onChange={(event) => onSidekickModelChange(event.target.value as SidekickModelId)}
                className="h-10 w-full rounded-[3px] border border-[#474d57] bg-[#0b0e11] px-3 text-xs font-medium text-[#eaecef] outline-none focus:border-[#fcd535] focus:ring-1 focus:ring-[#fcd535]/20"
              >
                {SIDEKICK_MODEL_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label} · {option.group}</option>
                ))}
              </select>
              <p className="text-[10px] leading-4 text-[#848e9c]">
                <span className="font-medium text-[#fcd535]">{selectedSidekickModel.label}</span> · {selectedSidekickModel.description}
              </p>
            </div>
            <p className="mt-2 text-[9px] leading-4 text-[#5e6673]">Model được lưu trên thiết bị. Mỗi model có mức sử dụng credit VietAPI khác nhau.</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#2b3139] bg-[#181a20] p-3">
            <div>
              <p className={`text-xs font-medium ${sidekickProviderKey ? "text-[#0ecb81]" : "text-[#eaecef]"}`}>{sidekickProviderKey ? "API đã kết nối" : "Chưa dùng API key riêng"}</p>
              <p className="mt-1 text-[10px] leading-4 text-[#5e6673]">Key chỉ tồn tại trong bộ nhớ của tab và mất khi tải lại trang.</p>
            </div>
            <button type="button" onClick={() => setKeyDialogOpen(true)} className={`ui-pressable min-h-9 rounded-[3px] border px-3 text-[10px] font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fcd535] ${sidekickProviderKey ? "border-[#0ecb81]/40 text-[#0ecb81]" : "border-[#4b421f] bg-[#3d3215]/30 text-[#fcd535]"}`}>
              {sidekickProviderKey ? "Quản lý kết nối" : "Kết nối API"}
            </button>
          </div>
          <ApiKeyDialog
            open={keyDialogOpen}
            sessionKey={sidekickProviderKey}
            model={sidekickModel}
            onClose={() => setKeyDialogOpen(false)}
            onConnected={(key) => {
              onSidekickProviderKeyChange(key);
              setKeyDialogOpen(false);
            }}
            onCleared={() => onSidekickProviderKeyChange("")}
          />
        </SettingsGroup>

        <SettingsGroup title="Kiểm định và tình trạng dữ liệu" description="Xem độ đầy đủ của dữ liệu và kiểm tra lại kế hoạch trên lịch sử." icon={ShieldCheck}>
          <div className="space-y-2.5">
            <FourTabDiagnostics snapshot={analysisSnapshot} />
            <CalibrationSummaryPanel symbol={symbol} timeframe={timeframe} revision={calibrationRevision} />
            <WalkForwardCalibrationPanel
              contract={contract}
              symbol={symbol}
              timeframe={timeframe}
              onSaved={() => setCalibrationRevision((revision) => revision + 1)}
            />
          </div>
        </SettingsGroup>
      </div>
    </section>
  );
}
