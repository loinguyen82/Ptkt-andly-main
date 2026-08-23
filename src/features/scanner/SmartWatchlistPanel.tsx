import { useEffect, useMemo, useState } from "react";
import type { ScannerTabResult } from "@/features/dashboardTabs";
import { qualitativeStrength } from "@/presentation/everyday-language";

interface SmartWatchlistPanelProps {
  results: ScannerTabResult[];
  onSelect: (result: ScannerTabResult) => void;
}

const STORAGE_KEY = "spidertrade.smart-watchlist.v1";

function resultKey(result: Pick<ScannerTabResult, "symbol" | "timeframe">) {
  return `${result.symbol}:${result.timeframe}`;
}

function readPinnedKeys() {
  if (typeof window === "undefined") return [] as string[];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function ResultRow({
  result,
  pinned,
  onSelect,
  onTogglePin,
}: {
  result: ScannerTabResult;
  pinned: boolean;
  onSelect: (result: ScannerTabResult) => void;
  onTogglePin: (result: ScannerTabResult) => void;
}) {
  const isLong = result.type === "LONG";
  return (
    <div className="flex items-center gap-2 border-b border-[#2b3139] px-3 py-2.5 last:border-b-0">
      <button type="button" onClick={() => onSelect(result)} className="ui-pressable min-w-0 flex-1 text-left">
        <span className="flex items-center gap-2">
          <strong className="truncate text-[11px] font-semibold text-[#eaecef]">{result.symbol}</strong>
          <span className="rounded-[3px] bg-[#1e2329] px-1 py-0.5 text-[8px] text-[#848e9c]">{result.timeframe}</span>
          <span className={`text-[9px] font-semibold ${isLong ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{result.type}</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] text-[#5e6673]">
          <span>Cách giá {result.distancePercent.toFixed(2)}%</span>
          <span>{result.confirmedReactions} phản ứng</span>
          <span>{qualitativeStrength(result.score)}</span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => onTogglePin(result)}
        aria-label={pinned ? `Bỏ ghim ${result.symbol} ${result.timeframe}` : `Ghim ${result.symbol} ${result.timeframe}`}
        aria-pressed={pinned}
        className={`ui-pressable h-7 w-7 shrink-0 rounded-[3px] border text-xs ${pinned ? "border-[#fcd535] bg-[#3d3215] text-[#fcd535]" : "border-[#2b3139] text-[#5e6673] hover:text-[#b7bdc6]"}`}
      >
        {pinned ? "★" : "☆"}
      </button>
    </div>
  );
}

export default function SmartWatchlistPanel({ results, onSelect }: SmartWatchlistPanelProps) {
  const [pinnedKeys, setPinnedKeys] = useState<string[]>(readPinnedKeys);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pinnedKeys));
  }, [pinnedKeys]);

  const sortedResults = useMemo(
    () => [...results].sort((a, b) => b.score - a.score || a.distancePercent - b.distancePercent),
    [results],
  );
  const pinnedSet = useMemo(() => new Set(pinnedKeys), [pinnedKeys]);
  const pinnedResults = sortedResults.filter((result) => pinnedSet.has(resultKey(result)));
  const dynamicResults = sortedResults.filter((result) => !pinnedSet.has(resultKey(result))).slice(0, Math.max(0, 8 - pinnedResults.length));
  const visibleResults = [...pinnedResults, ...dynamicResults].slice(0, 8);

  const togglePin = (result: ScannerTabResult) => {
    const key = resultKey(result);
    setPinnedKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  };

  return (
    <section className="mx-3 mb-4 border border-[#2b3139] bg-[#181a20] sm:mx-4" aria-labelledby="smart-watchlist-title">
      <div className="flex items-center justify-between gap-3 border-b border-[#2b3139] px-3 py-2.5">
        <div>
          <h3 id="smart-watchlist-title" className="text-xs font-semibold text-[#eaecef]">Theo dõi thông minh</h3>
          <p className="mt-0.5 text-[9px] text-[#5e6673]">Tự lấy setup mạnh nhất từ lần quét; sao vàng được giữ ưu tiên.</p>
        </div>
        <span className="shrink-0 font-mono text-[9px] text-[#848e9c]">{visibleResults.length}/8</span>
      </div>

      {visibleResults.length > 0 ? (
        <div>
          {visibleResults.map((result) => (
            <ResultRow
              key={resultKey(result)}
              result={result}
              pinned={pinnedSet.has(resultKey(result))}
              onSelect={onSelect}
              onTogglePin={togglePin}
            />
          ))}
        </div>
      ) : (
        <p className="px-3 py-5 text-center text-[10px] text-[#848e9c]">Chạy Bộ quét thị trường để tạo danh sách theo dõi tự động.</p>
      )}
    </section>
  );
}
