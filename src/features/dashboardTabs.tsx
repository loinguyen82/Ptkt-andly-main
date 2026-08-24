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
  const volumeLabel = recentVolume && averageVolume
    ? recentVolume >= averageVolume ? "Cao hơn thường lệ" : "Thấp hơn thường lệ"
    : "—";

  return (
    <section className="ui-panel-enter px-3 py-4 sm:px-4" aria-labelledby="market-tools-title">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="market-tools-title" className="text-sm font-semibold text-[#eaecef]">Số liệu chính</h2>
          <p className="mt-1 text-[10px] text-[#5e6673]">{pair.symbol} · tình hình giá và dòng tiền</p>
        </div>
        <p className="font-mono text-xs text-[#848e9c]">Giao dịch 24h {ticker ? ticker.quoteVolume.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—"}</p>
      </div>

      <dl className="mt-4 grid grid-cols-2 border-l border-t border-[#2b3139] sm:grid-cols-3 xl:grid-cols-6">
        <div className="ui-stagger-item border-b border-r border-[#2b3139] p-3" style={{ "--motion-index": 0 } as CSSProperties}>
          <dt className="text-[10px] text-[#5e6673]">Sức mua/bán</dt>
          <dd className="mt-1 text-sm font-semibold text-[#fcd535]">{rsi === null ? "—" : rsi.toFixed(1)}</dd>
          <p className="mt-0.5 text-[9px] text-[#848e9c]">{classifyRsi(rsi)}</p>
        </div>
        <div className="ui-stagger-item border-b border-r border-[#2b3139] p-3" style={{ "--motion-index": 1 } as CSSProperties}>
          <dt className="text-[10px] text-[#5e6673]">Động lượng</dt>
          <dd className={`mt-1 text-sm font-semibold ${macd === null ? "text-[#848e9c]" : macd >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>
            {macd === null ? "—" : macd >= 0 ? "Tăng" : "Giảm"}
          </dd>
        </div>
        <div className="ui-stagger-item border-b border-r border-[#2b3139] p-3" style={{ "--motion-index": 2 } as CSSProperties}>
          <dt className="text-[10px] text-[#5e6673]">Khối lượng</dt>
          <dd className="mt-1 text-sm font-semibold text-[#eaecef]">{volumeLabel}</dd>
        </div>
        <div className="ui-stagger-item border-b border-r border-[#2b3139] p-3" style={{ "--motion-index": 3 } as CSSProperties}>
          <dt className="text-[10px] text-[#5e6673]">Phí giữ lệnh</dt>
          <dd className="mt-1 font-mono text-sm font-semibold text-[#eaecef]">{premium ? `${(premium.lastFundingRate * 100).toFixed(4)}%` : "—"}</dd>
        </div>
        <div className="ui-stagger-item border-b border-r border-[#2b3139] p-3" style={{ "--motion-index": 4 } as CSSProperties}>
          <dt className="text-[10px] text-[#5e6673]">Tài khoản nghiêng mua</dt>
          <dd className="mt-1 font-mono text-sm font-semibold text-[#0ecb81]">{ratio ? `${(ratio.longAccount * 100).toFixed(1)}%` : "—"}</dd>
        </div>
        <div className="ui-stagger-item border-b border-r border-[#2b3139] p-3" style={{ "--motion-index": 5 } as CSSProperties}>
          <dt className="text-[10px] text-[#5e6673]">Vị thế đang mở</dt>
          <dd className="mt-1 truncate font-mono text-sm font-semibold text-[#eaecef]">{openInterest ? openInterest.openInterest.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—"}</dd>
        </div>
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
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="scanner-title" className="text-sm font-semibold text-[#eaecef]">Bộ quét thị trường</h2>
          <p className="mt-1 text-[10px] text-[#5e6673]">{running ? `Đang quét ${progress}%${results.length ? ` · giữ ${results.length} kết quả trước` : ""}` : results.length ? `${results.length} vùng phản ứng mạnh` : "Tìm thị trường đang có tín hiệu đáng chú ý"}</p>
        </div>
        <button type="button" onClick={running ? onCancel : onScan} className={`ui-pressable h-8 rounded-[3px] bg-[#fcd535] px-3 text-xs font-medium text-[#181a20] ${running ? "ui-shimmer" : ""}`}>
          {running ? "Dừng" : results.length ? "Quét lại" : "Bắt đầu quét"}
        </button>
      </div>

      {running && <div className="ui-alert-enter mt-4 h-1 overflow-hidden bg-[#2b3139]" role="progressbar" aria-label="Tiến độ quét" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-[#fcd535] transition-[width] duration-500 ease-out" style={{ width: `${progress}%` }} /></div>}
      {error && <p role="alert" className="ui-alert-enter mt-3 border border-[#4b421f] bg-[#3d3215] px-3 py-2 text-xs text-[#fcd535]">{error}</p>}
      {notice && !error && <p role="status" className="ui-alert-enter mt-3 border border-[#2b3139] bg-[#111318] px-3 py-2 text-xs text-[#848e9c]">{notice}</p>}

      {results.length > 0 && (
        <div className="mt-4 grid grid-cols-3 overflow-hidden rounded-[5px] border border-[#2b3139] bg-[#111318]">
          <button type="button" aria-pressed={filter === "ALL"} onClick={() => setFilter("ALL")} className={`ui-pressable px-2 py-2 text-left ${filter === "ALL" ? "bg-[#2b3139]" : "hover:bg-[#181a20]"}`}>
            <span className="block text-[9px] text-[#5e6673]">Tất cả</span>
            <strong className="mt-0.5 block font-mono text-sm text-[#eaecef]">{results.length}</strong>
          </button>
          <button type="button" aria-pressed={filter === "SHORT"} onClick={() => setFilter("SHORT")} className={`ui-pressable border-l border-[#2b3139] px-2 py-2 text-left ${filter === "SHORT" ? "bg-[#321d23]" : "hover:bg-[#181a20]"}`}>
            <span className="block text-[9px] text-[#f6465d]">Mốc Short</span>
            <strong className="mt-0.5 block font-mono text-sm text-[#f6465d]">{shortCount}</strong>
          </button>
          <button type="button" aria-pressed={filter === "LONG"} onClick={() => setFilter("LONG")} className={`ui-pressable border-l border-[#2b3139] px-2 py-2 text-left ${filter === "LONG" ? "bg-[#13362d]" : "hover:bg-[#181a20]"}`}>
            <span className="block text-[9px] text-[#0ecb81]">Mốc Long</span>
            <strong className="mt-0.5 block font-mono text-sm text-[#0ecb81]">{longCount}</strong>
          </button>
        </div>
      )}

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {visibleResults.map((result, index) => {
          const isLong = result.type === "LONG";
          const strategyEvaluation = result.strategyEvaluation;
          return (
            <button
              type="button"
              key={`${result.symbol}-${result.timeframe}`}
              onClick={() => onSelect(result)}
              style={{ "--motion-index": index } as CSSProperties}
              className={`ui-pressable ui-stagger-item group min-h-28 rounded-[5px] border bg-[#111318] p-3 text-left hover:-translate-y-0.5 ${isLong ? "border-[#204d42] hover:border-[#0ecb81]" : "border-[#522931] hover:border-[#f6465d]"}`}
            >
              <span className="flex items-start justify-between gap-3">
                <span>
                  <strong className="block text-xs font-semibold text-[#eaecef]">{result.symbol}</strong>
                  <span className="mt-1 inline-flex rounded-[3px] bg-[#1e2329] px-1.5 py-0.5 text-[9px] font-semibold text-[#b7bdc6]">{result.timeframe}</span>
                </span>
                <span className={`rounded-[3px] px-2 py-1 text-[10px] font-semibold ${isLong ? "bg-[#13362d] text-[#0ecb81]" : "bg-[#321d23] text-[#f6465d]"}`}>
                  {isLong ? "LONG" : "SHORT"}
                </span>
              </span>
              <span className={`mt-3 block font-mono text-base font-semibold tabular-nums ${isLong ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>
                {result.price.toLocaleString("en-US", { maximumFractionDigits: 8 })}
              </span>
              <span className="mt-2 flex items-center justify-between gap-2 text-[9px] text-[#848e9c]">
                <span>Cách giá {result.distancePercent.toFixed(2)}%</span>
                <span>{result.confirmedReactions} phản ứng · {result.touches} chạm · {qualitativeStrength(result.score)}</span>
              </span>
              {strategyEvaluation && (
                <span
                  aria-label={`Strategy provenance ${strategyEvaluation.scriptId}`}
                  className="mt-2 block border-t border-[#2b3139] pt-2 text-[9px] text-[#5e6673]"
                  title={`scriptHash=${strategyEvaluation.scriptHash} · evaluationId=${strategyEvaluation.evaluationId} · candleCutoff=${strategyEvaluation.context.candleCutoff} · snapshots=${strategyEvaluation.context.snapshotIds.join(",")}`}
                >
                  <span className="block text-[#848e9c]">
                    <span className="font-medium text-[#b7bdc6]">{strategyEvaluation.scriptId}</span>
                    {` · đạt ${(strategyEvaluation.score * 100).toFixed(0)}% · dữ liệu ${(strategyEvaluation.coverage * 100).toFixed(0)}%`}
                  </span>
                  <span className="mt-0.5 block font-mono">
                    script {shortFingerprint(strategyEvaluation.scriptHash)} · eval {shortFingerprint(strategyEvaluation.evaluationId)}
                  </span>
                  <span className="mt-0.5 block font-mono">cutoff {scannerCutoffLabel(strategyEvaluation.context.candleCutoff)}</span>
                </span>
              )}
            </button>
          );
        })}
        {!running && results.length === 0 && <p className="col-span-full rounded-[5px] border border-dashed border-[#2b3139] px-4 py-8 text-center text-xs text-[#848e9c]">Chưa có kết quả. Bấm “Bắt đầu quét” khi bạn cần tìm thị trường nổi bật.</p>}
        {!running && results.length > 0 && visibleResults.length === 0 && <p className="col-span-full rounded-[5px] border border-dashed border-[#2b3139] px-4 py-8 text-center text-xs text-[#848e9c]">Chưa có mốc {filter === "LONG" ? "Long" : "Short"} đạt chuẩn trong lần quét này.</p>}
      </div>
    </section>
  );
}
