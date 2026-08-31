import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { TradingPair } from "@/data/tradingData";
import { qualitativeStrength } from "@/presentation/everyday-language";

export interface MarketTabProps {
  pair: TradingPair;
  rsi: number | null;
  macd: number | null;
  recentVolume?: number;
  averageVolume?: number;
  premium?: { lastFundingRate: number };
  ratio?: { longAccount: number };
  openInterest?: { openInterest: number };
  ticker?: { quoteVolume: number };
  classifyRsi: (value: number | null) => string;
  children: ReactNode;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function MarkerTrack({ value, label }: { value: number; label: string }) {
  const position = clampPercent(value);
  return (
    <div className="mt-3" aria-label={`${label}: ${position.toFixed(1)}%`}>
      <div className="relative h-1.5 rounded-full bg-[#2b3139]">
        <span className="absolute inset-y-0 left-[30%] w-px bg-[#5e6673]" aria-hidden="true" />
        <span className="absolute inset-y-0 left-[70%] w-px bg-[#5e6673]" aria-hidden="true" />
        <span
          aria-hidden="true"
          className="absolute top-1/2 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#fcd535]"
          style={{ left: `${position}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[8px] text-[#5e6673]"><span>30</span><span>50</span><span>70</span></div>
    </div>
  );
}

function RatioTrack({ value, tone }: { value: number; tone: "positive" | "negative" | "neutral" }) {
  const width = clampPercent(value);
  const fill = tone === "positive" ? "bg-[#0ecb81]" : tone === "negative" ? "bg-[#f6465d]" : "bg-[#fcd535]";
  return <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#2b3139]" aria-hidden="true"><div className={`h-full rounded-full ${fill}`} style={{ width: `${width}%` }} /></div>;
}

function CompactStat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0 rounded-[6px] border border-[#2b3139] bg-[#111318] px-3 py-2.5">
      <dt className="text-[9px] text-[#5e6673]">{label}</dt>
      <dd className="mt-1 truncate font-mono text-xs font-semibold tabular-nums text-[#eaecef]">{value}</dd>
      {detail && <p className="mt-0.5 truncate text-[9px] text-[#848e9c]">{detail}</p>}
    </div>
  );
}

export function MarketTab({
  pair,
  rsi,
  macd,
  recentVolume,
  averageVolume,
  premium,
  ratio,
  openInterest,
  ticker,
  classifyRsi,
  children,
}: MarketTabProps) {
  const volumeRatio = recentVolume !== undefined && averageVolume !== undefined && averageVolume > 0
    ? recentVolume / averageVolume
    : undefined;
  const volumeLabel = volumeRatio === undefined
    ? "Chưa đủ dữ liệu"
    : volumeRatio >= 1.15
      ? "Cao hơn thường lệ"
      : volumeRatio <= 0.85
        ? "Thấp hơn thường lệ"
        : "Quanh mức bình thường";
  const longPercent = ratio ? clampPercent(ratio.longAccount * 100) : undefined;

  return (
    <section className="ui-panel-enter px-3 py-4 sm:px-4" aria-labelledby="market-tools-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="market-tools-title" className="text-sm font-semibold text-[#eaecef]">Tình trạng nhanh</h2>
          <p className="mt-1 text-[10px] text-[#5e6673]">{pair.symbol} · nhìn trạng thái chính trước, số liệu phụ ở dưới</p>
        </div>
        <span className="shrink-0 rounded-[4px] border border-[#2b3139] bg-[#111318] px-2 py-1 text-[9px] text-[#848e9c]">Live market</span>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <article className="rounded-[7px] border border-[#2b3139] bg-[#111318] p-3.5">
          <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">Sức mua / bán</p>
          <div className="mt-1.5 flex items-end justify-between gap-3">
            <strong className="font-mono text-xl font-semibold tabular-nums text-[#fcd535]">{rsi === null ? "—" : rsi.toFixed(1)}</strong>
            <span className="text-[10px] text-[#b7bdc6]">{classifyRsi(rsi)}</span>
          </div>
          {rsi !== null ? <MarkerTrack value={rsi} label="RSI" /> : <div className="mt-3 h-1.5 rounded-full bg-[#2b3139]" />}
        </article>

        <article className="rounded-[7px] border border-[#2b3139] bg-[#111318] p-3.5">
          <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">Động lượng</p>
          <strong className={`mt-1.5 block text-xl font-semibold ${macd === null ? "text-[#848e9c]" : macd >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>
            {macd === null ? "Chưa rõ" : macd >= 0 ? "Đang tăng" : "Đang giảm"}
          </strong>
          <p className="mt-2 text-[10px] leading-4 text-[#848e9c]">MACD hiện {macd === null ? "chưa đủ dữ liệu" : macd >= 0 ? "ở phía dương" : "ở phía âm"}.</p>
        </article>

        <article className="rounded-[7px] border border-[#2b3139] bg-[#111318] p-3.5">
          <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">Khối lượng</p>
          <strong className="mt-1.5 block text-base font-semibold text-[#eaecef]">{volumeLabel}</strong>
          <p className="mt-2 font-mono text-[10px] tabular-nums text-[#848e9c]">{volumeRatio === undefined ? "—" : `${volumeRatio.toFixed(2)}× trung bình`}</p>
          {volumeRatio !== undefined && <RatioTrack value={Math.min(100, volumeRatio / 2 * 100)} tone={volumeRatio >= 1 ? "positive" : "neutral"} />}
        </article>
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <CompactStat label="Funding" value={premium ? `${(premium.lastFundingRate * 100).toFixed(4)}%` : "—"} detail="Phí giữ vị thế" />
        <div className="min-w-0 rounded-[6px] border border-[#2b3139] bg-[#111318] px-3 py-2.5">
          <dt className="text-[9px] text-[#5e6673]">Tài khoản nghiêng mua</dt>
          <dd className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#eaecef]">{longPercent === undefined ? "—" : `${longPercent.toFixed(1)}%`}</dd>
          {longPercent !== undefined && <RatioTrack value={longPercent} tone={longPercent >= 55 ? "positive" : longPercent <= 45 ? "negative" : "neutral"} />}
        </div>
        <CompactStat label="Open interest" value={openInterest ? openInterest.openInterest.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"} detail="Vị thế đang mở" />
        <CompactStat label="Giao dịch 24h" value={ticker ? ticker.quoteVolume.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—"} detail="Quote volume" />
      </dl>

      <div className="mt-4 space-y-2">{children}</div>
    </section>
  );
}

export interface ScannerTabStrategyEvaluation {
  scriptId: string;
  scriptHash: string;
  evaluationId: string;
  score: number;
  coverage: number;
  context: {
    candleCutoff: number;
    snapshotIds: string[];
  };
}

export interface ScannerTabResult {
  symbol: string;
  timeframe: string;
  score: number;
  type: "LONG" | "SHORT";
  price: number;
  distancePercent: number;
  touches: number;
  confirmedReactions: number;
  strategyEvaluation?: ScannerTabStrategyEvaluation;
}

export interface ScannerTabProps {
  results: ScannerTabResult[];
  progress: number;
  running: boolean;
  error?: string;
  notice?: string;
  onScan: () => void;
  onCancel: () => void;
  onSelect: (result: ScannerTabResult) => void;
}

function shortFingerprint(value: string): string {
  return value.length <= 10 ? value : `${value.slice(0, 8)}…`;
}

function scannerCutoffLabel(value: number): string {
  if (!Number.isSafeInteger(value) || value <= 0) return "—";
  return new Date(value).toISOString().replace(".000Z", "Z");
}

export function ScannerTab({ results, progress, running, error, notice, onScan, onCancel, onSelect }: ScannerTabProps) {
  const [filter, setFilter] = useState<"ALL" | "LONG" | "SHORT">("ALL");
  const longCount = results.filter((result) => result.type === "LONG").length;
  const shortCount = results.length - longCount;
  const visibleResults = useMemo(
    () => filter === "ALL" ? results : results.filter((result) => result.type === filter),
    [filter, results],
  );

  return (
    <section className="ui-panel-enter px-3 py-4 sm:px-4" aria-labelledby="scanner-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="scanner-title" className="text-sm font-semibold text-[#eaecef]">Bộ quét thị trường</h2>
          <p className="mt-1 text-[10px] text-[#5e6673]">{running ? `Đang quét ${progress}%${results.length ? ` · giữ ${results.length} kết quả cũ` : ""}` : results.length ? "Ưu tiên vùng có phản ứng rõ và gần giá" : "Tìm vùng phản ứng đáng chú ý trên thị trường"}</p>
        </div>
        <button type="button" onClick={running ? onCancel : onScan} className={`ui-pressable min-h-9 shrink-0 rounded-[5px] bg-[#fcd535] px-3 text-xs font-semibold text-[#181a20] ${running ? "ui-shimmer" : ""}`}>
          {running ? "Dừng" : results.length ? "Quét lại" : "Bắt đầu quét"}
        </button>
      </div>

      {running && <div className="ui-alert-enter mt-4 h-1.5 overflow-hidden rounded-full bg-[#2b3139]" role="progressbar" aria-label="Tiến độ quét" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-[#fcd535] transition-[width] duration-500 ease-out" style={{ width: `${progress}%` }} /></div>}
      {error && <p role="alert" className="ui-alert-enter mt-3 rounded-[5px] border border-[#4b421f] bg-[#3d3215] px-3 py-2 text-xs text-[#fcd535]">{error}</p>}
      {notice && !error && <p role="status" className="ui-alert-enter mt-3 rounded-[5px] border border-[#2b3139] bg-[#111318] px-3 py-2 text-xs text-[#848e9c]">{notice}</p>}

      {results.length > 0 && (
        <div className="mt-4 grid grid-cols-3 gap-2" aria-label="Lọc kết quả quét">
          {([
            ["ALL", "Tất cả", results.length, "text-[#eaecef]"],
            ["LONG", "Long", longCount, "text-[#0ecb81]"],
            ["SHORT", "Short", shortCount, "text-[#f6465d]"],
          ] as const).map(([id, label, count, textTone]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`ui-pressable rounded-[6px] border px-3 py-2 text-left ${filter === id ? "border-[#5e6673] bg-[#1e2329]" : "border-[#2b3139] bg-[#111318] hover:border-[#474d57]"}`}
            >
              <span className="block text-[9px] text-[#5e6673]">{label}</span>
              <strong className={`mt-0.5 block font-mono text-base tabular-nums ${textTone}`}>{count}</strong>
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {visibleResults.map((result, index) => {
          const isLong = result.type === "LONG";
          const strategyEvaluation = result.strategyEvaluation;
          const reactionRate = result.touches > 0
            ? clampPercent(result.confirmedReactions / result.touches * 100)
            : undefined;
          return (
            <article
              key={`${result.symbol}-${result.timeframe}`}
              style={{ "--motion-index": index } as CSSProperties}
              className={`ui-stagger-item overflow-hidden rounded-[7px] border bg-[#111318] ${isLong ? "border-[#204d42]" : "border-[#522931]"}`}
            >
              <button type="button" onClick={() => onSelect(result)} className="ui-pressable block w-full p-3 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#fcd535]">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <strong className="truncate text-sm font-semibold text-[#eaecef]">{result.symbol}</strong>
                      <span className="rounded-[3px] bg-[#1e2329] px-1.5 py-0.5 text-[9px] font-medium text-[#b7bdc6]">{result.timeframe}</span>
                    </span>
                    <span className={`mt-2 block font-mono text-base font-semibold tabular-nums ${isLong ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>
                      {result.price.toLocaleString("en-US", { maximumFractionDigits: 8 })}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold ${isLong ? "bg-[#13362d] text-[#0ecb81]" : "bg-[#321d23] text-[#f6465d]"}`}>
                    {isLong ? "LONG" : "SHORT"}
                  </span>
                </span>

                <span className="mt-3 grid grid-cols-3 gap-2">
                  <span className="rounded-[5px] bg-[#181a20] px-2 py-2">
                    <span className="block text-[8px] text-[#5e6673]">Cách giá</span>
                    <strong className="mt-0.5 block font-mono text-[10px] tabular-nums text-[#eaecef]">{result.distancePercent.toFixed(2)}%</strong>
                  </span>
                  <span className="rounded-[5px] bg-[#181a20] px-2 py-2">
                    <span className="block text-[8px] text-[#5e6673]">Phản ứng</span>
                    <strong className="mt-0.5 block font-mono text-[10px] tabular-nums text-[#eaecef]">{result.confirmedReactions}/{result.touches}</strong>
                  </span>
                  <span className="rounded-[5px] bg-[#181a20] px-2 py-2">
                    <span className="block text-[8px] text-[#5e6673]">Độ mạnh</span>
                    <strong className="mt-0.5 block truncate text-[10px] text-[#eaecef]">{qualitativeStrength(result.score)}</strong>
                  </span>
                </span>

                <span className="mt-3 block">
                  <span className="flex items-center justify-between text-[9px] text-[#848e9c]"><span>Tỷ lệ phản ứng</span><span>{reactionRate === undefined ? "—" : `${reactionRate.toFixed(0)}%`}</span></span>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[#2b3139]">
                    <span className={`block h-full rounded-full ${isLong ? "bg-[#0ecb81]" : "bg-[#f6465d]"}`} style={{ width: `${reactionRate ?? 0}%` }} />
                  </span>
                </span>
              </button>

              {strategyEvaluation && (
                <details className="group border-t border-[#2b3139] bg-[#0f1115]">
                  <summary className="ui-pressable flex min-h-9 cursor-pointer list-none items-center justify-between px-3 text-[9px] text-[#848e9c] hover:text-[#b7bdc6]">
                    Chi tiết strategy
                    <span aria-hidden="true" className="transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <div className="border-t border-[#2b3139] px-3 py-2 text-[9px] leading-4 text-[#5e6673]" title={`scriptHash=${strategyEvaluation.scriptHash} · evaluationId=${strategyEvaluation.evaluationId} · candleCutoff=${strategyEvaluation.context.candleCutoff} · snapshots=${strategyEvaluation.context.snapshotIds.join(",")}`}>
                    <p><span className="font-medium text-[#b7bdc6]">{strategyEvaluation.scriptId}</span>{` · đạt ${(strategyEvaluation.score * 100).toFixed(0)}% · dữ liệu ${(strategyEvaluation.coverage * 100).toFixed(0)}%`}</p>
                    <p className="mt-1 font-mono">script {shortFingerprint(strategyEvaluation.scriptHash)} · eval {shortFingerprint(strategyEvaluation.evaluationId)}</p>
                    <p className="font-mono">cutoff {scannerCutoffLabel(strategyEvaluation.context.candleCutoff)}</p>
                  </div>
                </details>
              )}
            </article>
          );
        })}
        {!running && results.length === 0 && <p className="col-span-full rounded-[7px] border border-dashed border-[#2b3139] px-4 py-8 text-center text-xs text-[#848e9c]">Chưa có kết quả. Bấm “Bắt đầu quét” khi bạn cần tìm thị trường nổi bật.</p>}
        {!running && results.length > 0 && visibleResults.length === 0 && <p className="col-span-full rounded-[7px] border border-dashed border-[#2b3139] px-4 py-8 text-center text-xs text-[#848e9c]">Chưa có mốc {filter === "LONG" ? "Long" : "Short"} đạt chuẩn trong lần quét này.</p>}
      </div>
    </section>
  );
}
