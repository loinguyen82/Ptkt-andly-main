import { useEffect, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { timeframes, type Timeframe } from "@/data/tradingData";
import type { TimeframeReactionLevels } from "@/features/analysis/timeframeReactionEngine";

interface TimeframeSelectorProps {
  selected: Timeframe;
  onSelect: (timeframe: Timeframe) => void;
  metrics?: Partial<Record<Timeframe, TimeframeReactionLevels>>;
  loading?: boolean;
  pricePrecision?: number;
  failedTimeframes?: readonly Timeframe[];
}

const featuredTimeframes: readonly Timeframe[] = ["15M", "1H", "4H", "1D"];
const moreTimeframes = timeframes.filter((timeframe) => !featuredTimeframes.includes(timeframe));

function compactLabel(timeframe: Timeframe): string {
  return timeframe.endsWith("M") ? timeframe.toLowerCase() : timeframe;
}

function formatReactionPrice(value: number | undefined, pricePrecision: number): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.min(8, Math.max(0, pricePrecision)),
  });
}

function metricDescription(timeframe: Timeframe, metric: TimeframeReactionLevels | undefined, pricePrecision: number, failed: boolean): string {
  if (failed) return `Khung thời gian ${timeframe}. Không tải được các mốc phản ứng.`;
  const resistance = formatReactionPrice(metric?.short?.price, pricePrecision);
  const support = formatReactionPrice(metric?.long?.price, pricePrecision);
  return `Khung thời gian ${timeframe}. Kháng cự phản ứng ${resistance}. Hỗ trợ phản ứng ${support}.`;
}

function ReactionMetric({
  value,
  tone,
  loading,
  precision,
}: {
  value: number | undefined;
  tone: "short" | "long";
  loading: boolean;
  precision: number;
}) {
  const color = tone === "short" ? "text-[#f6465d]" : "text-[#0ecb81]";
  return (
    <span
      aria-hidden="true"
      className={`block min-h-3 whitespace-nowrap font-mono text-[9px] font-semibold leading-3 tabular-nums transition-colors duration-300 ${value === undefined ? "text-[#3f4650]" : color} ${loading && value === undefined ? "ui-soft-pulse" : ""}`}
    >
      {formatReactionPrice(value, precision)}
    </span>
  );
}

function canonicalTimeframeOrder(values: readonly Timeframe[]): Timeframe[] {
  const rank = new Map(timeframes.map((timeframe, index) => [timeframe, index]));
  return [...new Set(values)].sort((left, right) => (rank.get(left) ?? 0) - (rank.get(right) ?? 0));
}

export default function TimeframeSelector({
  selected,
  onSelect,
  metrics = {},
  loading = false,
  pricePrecision = 2,
  failedTimeframes = [],
}: TimeframeSelectorProps) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const mobileActiveRef = useRef<HTMLButtonElement>(null);
  const selectedIsMore = moreTimeframes.includes(selected);
  const desktopTimeframes = canonicalTimeframeOrder(
    selectedIsMore ? [...featuredTimeframes, selected] : featuredTimeframes,
  );
  const selectedMetric = metrics[selected];
  const selectedFailed = failedTimeframes.includes(selected);

  useEffect(() => {
    const active = mobileActiveRef.current;
    if (!active || typeof active.scrollIntoView !== "function") return;
    active.scrollIntoView({ block: "nearest", inline: "center" });
  }, [selected]);

  const choose = (timeframe: Timeframe) => {
    onSelect(timeframe);
    menuRef.current?.removeAttribute("open");
  };

  return (
    <nav className="relative z-30 border-b border-[#2b3139] bg-[#0b0e11] px-2 sm:px-4" aria-label="Chọn khung thời gian">
      <div className="sm:hidden">
        <div
          data-testid="timeframe-mobile-strip"
          className="flex min-h-11 items-stretch gap-1 overflow-x-auto overscroll-x-contain py-1"
          role="group"
        >
          {timeframes.map((timeframe) => {
            const metric = metrics[timeframe];
            const active = selected === timeframe;
            const failed = failedTimeframes.includes(timeframe);
            return (
              <button
                key={timeframe}
                ref={active ? mobileActiveRef : undefined}
                type="button"
                data-timeframe={timeframe}
                aria-pressed={active}
                aria-label={metricDescription(timeframe, metric, pricePrecision, failed)}
                onClick={() => choose(timeframe)}
                className={`ui-pressable relative min-w-12 flex-none rounded-[4px] px-2 py-2 text-center text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] ${active ? "bg-[#1e2329] text-[#fcd535]" : "text-[#848e9c]"}`}
              >
                {compactLabel(timeframe)}
                {active && <span aria-hidden="true" className="ui-tab-indicator absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#fcd535]" />}
                {failed && <span aria-hidden="true" className="absolute right-1 top-0.5 text-[8px] font-semibold text-[#f6465d]">!</span>}
              </button>
            );
          })}
        </div>

        <div
          data-testid="timeframe-mobile-metrics"
          className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-[#1e2329] px-1 py-1.5"
        >
          <div className="min-w-0 text-left">
            <span className="block text-[8px] uppercase tracking-[0.08em] text-[#5e6673]">Kháng cự</span>
            <span className={`block truncate font-mono text-[10px] font-semibold tabular-nums ${selectedMetric?.short?.price === undefined ? "text-[#3f4650]" : "text-[#f6465d]"}`}>
              {formatReactionPrice(selectedMetric?.short?.price, pricePrecision)}
            </span>
          </div>
          <div className="min-w-[72px] text-center">
            <span className="block text-[8px] uppercase tracking-[0.08em] text-[#5e6673]">Mốc phản ứng</span>
            <span className={`block text-[10px] font-semibold ${selectedFailed ? "text-[#f6465d]" : "text-[#fcd535]"}`}>
              {selectedFailed ? "Lỗi dữ liệu" : compactLabel(selected)}
            </span>
          </div>
          <div className="min-w-0 text-right">
            <span className="block text-[8px] uppercase tracking-[0.08em] text-[#5e6673]">Hỗ trợ</span>
            <span className={`block truncate font-mono text-[10px] font-semibold tabular-nums ${selectedMetric?.long?.price === undefined ? "text-[#3f4650]" : "text-[#0ecb81]"}`}>
              {formatReactionPrice(selectedMetric?.long?.price, pricePrecision)}
            </span>
          </div>
        </div>
      </div>

      <div data-testid="timeframe-desktop-strip" className="hidden min-h-[66px] items-stretch gap-2 sm:flex" role="group">
        <div className="flex w-12 flex-none flex-col items-center justify-center text-[9px] uppercase tracking-[0.12em] text-[#5e6673]">
          <span>Khung</span>
          <span className="mt-1 h-1.5 w-1.5 rounded-full bg-[#fcd535]" aria-hidden="true" />
        </div>

        {desktopTimeframes.map((timeframe) => {
          const metric = metrics[timeframe];
          const active = selected === timeframe;
          const failed = failedTimeframes.includes(timeframe);
          return (
            <button
              key={timeframe}
              type="button"
              data-timeframe={timeframe}
              aria-pressed={active}
              aria-label={metricDescription(timeframe, metric, pricePrecision, failed)}
              onClick={() => choose(timeframe)}
              className={`ui-pressable relative flex min-w-0 flex-1 flex-col items-center justify-center rounded-[5px] px-2 py-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535] sm:max-w-[92px] ${active ? "bg-[#1e2329]" : "hover:bg-[#181a20]"}`}
            >
              <ReactionMetric value={metric?.short?.price} tone="short" loading={loading} precision={pricePrecision} />
              <span className={`my-0.5 block text-[11px] font-semibold leading-4 transition-[color,transform] duration-300 ${active ? "scale-105 text-[#fcd535]" : "text-[#848e9c]"}`}>
                {compactLabel(timeframe)}
              </span>
              <ReactionMetric value={metric?.long?.price} tone="long" loading={loading} precision={pricePrecision} />
              {active && <span aria-hidden="true" className="ui-tab-indicator absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#fcd535]" />}
              {failed && <span aria-hidden="true" title="Không tải được mốc phản ứng" className="absolute right-1 top-1 text-[9px] font-semibold text-[#f6465d]">!</span>}
            </button>
          );
        })}

        <details ref={menuRef} className="group relative min-w-[68px] flex-none">
          <summary className="ui-pressable flex h-full cursor-pointer list-none flex-col items-center justify-center rounded-[5px] px-1 py-1 text-[#848e9c] hover:bg-[#181a20] hover:text-[#eaecef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535]">
            <span className="flex items-center gap-0.5 text-[10px] font-semibold leading-4">
              Thêm
              <ChevronDown className="h-3 w-3 transition-transform duration-300 group-open:rotate-180" aria-hidden="true" />
            </span>
          </summary>
          <div className="ui-panel-enter absolute left-0 top-full z-50 grid min-w-48 border border-[#2b3139] bg-[#1e2329] py-1 shadow-2xl">
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 border-b border-[#2b3139] px-3 py-1.5 text-[8px] uppercase tracking-[0.12em] text-[#5e6673]">
              <span>Khung</span><span>Kháng cự</span><span>Hỗ trợ</span>
            </div>
            {moreTimeframes.map((timeframe) => {
              const metric = metrics[timeframe];
              const failed = failedTimeframes.includes(timeframe);
              return (
                <button
                  key={timeframe}
                  type="button"
                  aria-pressed={selected === timeframe}
                  aria-label={metricDescription(timeframe, metric, pricePrecision, failed)}
                  onClick={() => choose(timeframe)}
                  className={`ui-pressable grid min-h-10 grid-cols-[1fr_auto_auto] items-center gap-x-3 px-3 text-left text-xs hover:bg-[#2b3139] ${selected === timeframe ? "text-[#fcd535]" : "text-[#b7bdc6]"}`}
                >
                  <span className="font-semibold">{compactLabel(timeframe)}</span>
                  <span className="font-mono text-[9px] text-[#f6465d]">{formatReactionPrice(metric?.short?.price, pricePrecision)}</span>
                  <span className="font-mono text-[9px] text-[#0ecb81]">{formatReactionPrice(metric?.long?.price, pricePrecision)}</span>
                  {failed && <span className="sr-only">Không tải được dữ liệu</span>}
                </button>
              );
            })}
          </div>
        </details>
      </div>

      {failedTimeframes.length > 0 && <p role="status" className="pb-1 text-right text-[9px] text-[#f6465d]">Không tải được mốc: {failedTimeframes.join(", ")}</p>}
      <p className="sr-only">Trên mobile, dải khung thời gian luôn theo thứ tự tăng dần; kháng cự và hỗ trợ phản ứng chỉ hiển thị cho khung đang chọn. Trên desktop, các khung nổi bật vẫn hiển thị mốc phản ứng riêng.</p>
    </nav>
  );
}
