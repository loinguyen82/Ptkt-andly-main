import { useEffect, useMemo, useState } from "react";
import {
  Download,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import {
  timeframes,
  type Timeframe,
} from "@/data/tradingData";
import {
  loadStrategyScriptLibrary,
  STRATEGY_SCRIPT_LIBRARY_EVENT,
  type StrategyScriptLibraryEntry,
} from "./strategyScriptLibrary";
import {
  DEFAULT_STRATEGY_TESTER_BARS,
  MAX_STRATEGY_TESTER_BARS,
  MIN_STRATEGY_TESTER_BARS,
  runHistoricalStrategyTester,
  type StrategyTesterLoadProgress,
} from "./strategyTesterLoader";
import type {
  StrategyTesterConfig,
  StrategyTesterResult,
  StrategyTesterTrade,
} from "./strategyTester";
import type { StrategyScript } from "./strategyScript";

interface StrategyTesterPanelProps {
  contract: BinanceFuturesContract;
  defaultTimeframe: Timeframe;
}

const inputClass = "h-9 w-full rounded-[4px] border border-[#2b3139] bg-[#111318] px-2.5 text-xs text-[#eaecef] outline-none transition-colors focus:border-[#fcd535]";
const selectClass = `${inputClass} appearance-none`;

function formatPercent(value: number, digits = 2): string {
  return `${(value * 100).toFixed(digits)}%`;
}

function formatNumber(value: number, digits = 2): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatPrice(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

function formatCutoff(value: number): string {
  if (!Number.isSafeInteger(value) || value <= 0) return "—";
  return new Date(value).toLocaleString("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function scriptLabel(entry: StrategyScriptLibraryEntry): string {
  return `${entry.script.name}${entry.source === "BUILT_IN" ? " · hệ thống" : " · đã lưu"}`;
}

function tradeStats(result: StrategyTesterResult) {
  const trades = result.trades;
  const wins = trades.filter((trade) => trade.netReturn > 0);
  const losses = trades.filter((trade) => trade.netReturn < 0);
  const avgReturn = trades.length > 0 ? result.netReturn / trades.length : 0;
  const avgWin = wins.length > 0 ? wins.reduce((sum, trade) => sum + trade.netReturn, 0) / wins.length : 0;
  const avgLoss = losses.length > 0 ? losses.reduce((sum, trade) => sum + trade.netReturn, 0) / losses.length : 0;
  const rewardRisk = avgLoss < 0 ? avgWin / Math.abs(avgLoss) : 0;
  const expectancy = result.winRate * avgWin + (1 - result.winRate) * avgLoss;
  const averageBars = trades.length > 0 ? trades.reduce((sum, trade) => sum + trade.barsHeld, 0) / trades.length : 0;

  let currentWinStreak = 0;
  let currentLossStreak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  for (const trade of trades) {
    if (trade.netReturn > 0) {
      currentWinStreak += 1;
      currentLossStreak = 0;
      maxWinStreak = Math.max(maxWinStreak, currentWinStreak);
    } else if (trade.netReturn < 0) {
      currentLossStreak += 1;
      currentWinStreak = 0;
      maxLossStreak = Math.max(maxLossStreak, currentLossStreak);
    }
  }

  return {
    avgReturn,
    avgWin,
    avgLoss,
    rewardRisk,
    expectancy,
    averageBars,
    maxWinStreak,
    maxLossStreak,
  };
}

function buildEquitySeries(result: StrategyTesterResult, initialEquity: number): number[] {
  const values = [initialEquity];
  let equity = initialEquity;
  for (const trade of result.trades) {
    equity *= 1 + trade.netReturn;
    values.push(equity);
  }
  return values;
}

function equityPoints(values: readonly number[], width: number, height: number, padding = 8): string {
  if (values.length === 0) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(max - min, 1e-9);
  return values.map((value, index) => {
    const x = padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2);
    const y = height - padding - ((value - min) / range) * (height - padding * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

function downloadTradesCsv(result: StrategyTesterResult): void {
  const header = [
    "direction",
    "signalCutoff",
    "entryTime",
    "entryPrice",
    "exitSignalCutoff",
    "exitTime",
    "exitPrice",
    "exitReason",
    "barsHeld",
    "grossReturn",
    "netReturn",
    "pnl",
  ];
  const rows = result.trades.map((trade) => [
    trade.direction,
    trade.signalCutoff,
    trade.entryTime,
    trade.entryPrice,
    trade.exitSignalCutoff ?? "",
    trade.exitTime,
    trade.exitPrice,
    trade.exitReason,
    trade.barsHeld,
    trade.grossReturn,
    trade.netReturn,
    trade.pnl,
  ]);
  const csv = [header, ...rows]
    .map((row) => row.map((value) => JSON.stringify(value)).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${result.symbol}-${result.timeframe}-strategy-tester.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function TradeRow({ trade, index }: { trade: StrategyTesterTrade; index: number }) {
  const positive = trade.netReturn >= 0;
  return (
    <tr className="border-t border-[#2b3139]">
      <td className="px-2 py-2 text-[#5e6673]">{index + 1}</td>
      <td className="px-2 py-2 font-mono text-[#b7bdc6]">{formatCutoff(trade.entryTime)}</td>
      <td className="px-2 py-2 font-mono text-[#b7bdc6]">{formatPrice(trade.entryPrice)}</td>
      <td className="px-2 py-2 font-mono text-[#b7bdc6]">{formatCutoff(trade.exitTime)}</td>
      <td className="px-2 py-2 font-mono text-[#b7bdc6]">{formatPrice(trade.exitPrice)}</td>
      <td className={`px-2 py-2 font-mono font-semibold ${positive ? "text-[#0ecb81]" : "text-[#f6465d]"}`}>{formatPercent(trade.netReturn)}</td>
      <td className="px-2 py-2 text-[#848e9c]">{trade.barsHeld}</td>
      <td className="px-2 py-2 text-[#5e6673]">{trade.exitReason}</td>
    </tr>
  );
}

export default function StrategyTesterPanel({ contract, defaultTimeframe }: StrategyTesterPanelProps) {
  const [library, setLibrary] = useState<StrategyScriptLibraryEntry[]>(() => loadStrategyScriptLibrary());
  const [timeframe, setTimeframe] = useState<Timeframe>(defaultTimeframe);
  const [entryScriptId, setEntryScriptId] = useState("");
  const [exitScriptId, setExitScriptId] = useState("");
  const [direction, setDirection] = useState<StrategyTesterConfig["direction"]>("LONG");
  const [bars, setBars] = useState(DEFAULT_STRATEGY_TESTER_BARS);
  const [initialEquity, setInitialEquity] = useState(10_000);
  const [tradeCostPercentPerSide, setTradeCostPercentPerSide] = useState(0.04);
  const [slippagePercentPerSide, setSlippagePercentPerSide] = useState(0.02);
  const [maxBarsInTrade, setMaxBarsInTrade] = useState(0);
  const [closeOpenPositionAtEnd, setCloseOpenPositionAtEnd] = useState(true);
  const [progress, setProgress] = useState<StrategyTesterLoadProgress>();
  const [result, setResult] = useState<StrategyTesterResult>();
  const [dataRange, setDataRange] = useState<{ start: number; end: number; frames: number }>();
  const [error, setError] = useState<string>();
  const [running, setRunning] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    const refresh = () => setLibrary(loadStrategyScriptLibrary());
    window.addEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, refresh);
    return () => window.removeEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (!library.some(({ script }) => script.id === entryScriptId)) {
      setEntryScriptId(library[0]?.script.id ?? "");
    }
    if (exitScriptId && !library.some(({ script }) => script.id === exitScriptId)) {
      setExitScriptId("");
    }
  }, [entryScriptId, exitScriptId, library]);

  useEffect(() => {
    setTimeframe(defaultTimeframe);
  }, [defaultTimeframe]);

  const entryScript = useMemo(
    () => library.find(({ script }) => script.id === entryScriptId)?.script,
    [entryScriptId, library],
  );
  const exitScript = useMemo(
    () => exitScriptId ? library.find(({ script }) => script.id === exitScriptId)?.script : undefined,
    [exitScriptId, library],
  );
  const stats = useMemo(() => result ? tradeStats(result) : undefined, [result]);
  const equity = useMemo(() => result ? buildEquitySeries(result, initialEquity) : [], [initialEquity, result]);
  const equityPointsValue = useMemo(() => equityPoints(equity, 760, 180), [equity]);

  const reset = () => {
    setResult(undefined);
    setDataRange(undefined);
    setError(undefined);
    setProgress(undefined);
  };

  const run = async () => {
    if (!entryScript) {
      setError("Chọn script Entry trước khi chạy.");
      return;
    }
    if (direction !== "LONG" && direction !== "SHORT") return;
    const controller = new AbortController();
    setRunning(true);
    setError(undefined);
    setResult(undefined);
    setDataRange(undefined);
    try {
      const runResult = await runHistoricalStrategyTester(
        {
          symbol: contract.apiSymbol,
          timeframe,
          direction,
          entryScript,
          exitScript,
          tradeCostPercentPerSide,
          slippagePercentPerSide,
          maxBarsInTrade: maxBarsInTrade > 0 ? maxBarsInTrade : undefined,
          initialEquity,
          closeOpenPositionAtEnd,
        },
        {
          contract,
          timeframe,
          bars,
          signal: controller.signal,
          onProgress: setProgress,
        },
      );
      setResult(runResult.result);
      setDataRange({
        start: runResult.data.startCutoff,
        end: runResult.data.endCutoff,
        frames: runResult.data.historical.frames.length,
      });
    } catch (runError) {
      if (runError instanceof Error && runError.name === "AbortError") return;
      setError(runError instanceof Error ? runError.message : "Không thể chạy Strategy Tester.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="ui-panel-enter border-t border-[#2b3139] bg-[#111318]" aria-labelledby="strategy-tester-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2b3139] px-3 py-3 sm:px-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 id="strategy-tester-title" className="text-sm font-semibold text-[#eaecef]">Strategy Tester</h2>
            <span className="rounded-[3px] border border-[#2b3139] bg-[#181a20] px-1.5 py-0.5 text-[9px] text-[#5e6673]">protected replay</span>
          </div>
          <p className="mt-1 text-[10px] text-[#5e6673]">Tái hiện tín hiệu ở nến đã đóng và khớp lệnh tại open nến kế tiếp.</p>
        </div>
        <div className="flex items-center gap-2">
          {result && (
            <button type="button" onClick={() => downloadTradesCsv(result)} className="ui-pressable inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-[#2b3139] px-2.5 text-[10px] font-medium text-[#b7bdc6] hover:border-[#474d57] hover:text-[#eaecef]">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              CSV
            </button>
          )}
          <button type="button" onClick={reset} disabled={running} className="ui-pressable inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-[#2b3139] px-2.5 text-[10px] font-medium text-[#b7bdc6] hover:border-[#474d57] hover:text-[#eaecef] disabled:opacity-40">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      <div className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4 xl:grid-cols-4">
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-medium text-[#848e9c]">Timeframe</span>
          <select value={timeframe} onChange={(event) => setTimeframe(event.target.value as Timeframe)} className={selectClass}>
            {timeframes.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-medium text-[#848e9c]">Data depth · candles</span>
          <input type="number" min={MIN_STRATEGY_TESTER_BARS} max={MAX_STRATEGY_TESTER_BARS} step={50} value={bars} onChange={(event) => setBars(Number(event.target.value))} className={inputClass} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-medium text-[#848e9c]">Direction</span>
          <select value={direction} onChange={(event) => setDirection(event.target.value as StrategyTesterConfig["direction"])} className={selectClass}>
            <option value="LONG">LONG</option>
            <option value="SHORT">SHORT</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-medium text-[#848e9c]">Initial equity</span>
          <input type="number" min={1} step={100} value={initialEquity} onChange={(event) => setInitialEquity(Math.max(1, Number(event.target.value)))} className={inputClass} />
        </label>
      </div>

      <div className="grid gap-3 border-t border-[#2b3139] p-3 sm:grid-cols-2 sm:p-4">
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-medium text-[#848e9c]">Entry script</span>
          <select value={entryScriptId} onChange={(event) => setEntryScriptId(event.target.value)} className={selectClass}>
            {library.map((entry) => <option key={entry.script.id} value={entry.script.id}>{scriptLabel(entry)}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-medium text-[#848e9c]">Exit script · tùy chọn</span>
          <select value={exitScriptId} onChange={(event) => setExitScriptId(event.target.value)} className={selectClass}>
            <option value="">Không dùng script Exit</option>
            {library.map((entry) => <option key={entry.script.id} value={entry.script.id}>{scriptLabel(entry)}</option>)}
          </select>
        </label>
      </div>

      {entryScript && (
        <div className="mx-3 mb-3 border border-[#2b3139] bg-[#0b0e11] p-3 sm:mx-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#eaecef]">{entryScript.name}</p>
              <p className="mt-1 text-[10px] text-[#5e6673]">{entryScript.description ?? "Không có mô tả"}</p>
            </div>
            <span className="rounded-[3px] bg-[#181a20] px-2 py-1 text-[9px] text-[#848e9c]">{entryScript.mode} · {entryScript.conditions.length} điều kiện · {entryScript.entrySide}</span>
          </div>
        </div>
      )}

      <div className="border-t border-[#2b3139] px-3 py-3 sm:px-4">
        <button type="button" onClick={() => setShowAdvanced((value) => !value)} className="ui-pressable text-[10px] font-medium text-[#848e9c] hover:text-[#eaecef]">
          {showAdvanced ? "Ẩn cài đặt nâng cao" : "Cài đặt nâng cao"}
        </button>
        {showAdvanced && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1.5 block text-[10px] text-[#848e9c]">Trade cost / side (%)</span>
              <input type="number" min={0} max={5} step={0.01} value={tradeCostPercentPerSide} onChange={(event) => setTradeCostPercentPerSide(Math.max(0, Number(event.target.value)))} className={inputClass} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[10px] text-[#848e9c]">Slippage / side (%)</span>
              <input type="number" min={0} max={5} step={0.01} value={slippagePercentPerSide} onChange={(event) => setSlippagePercentPerSide(Math.max(0, Number(event.target.value)))} className={inputClass} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[10px] text-[#848e9c]">Exit sau N nến</span>
              <input type="number" min={0} max={5000} step={1} value={maxBarsInTrade} onChange={(event) => setMaxBarsInTrade(Math.max(0, Number(event.target.value)))} className={inputClass} />
            </label>
            <label className="flex items-center gap-2 self-end pb-2 text-[10px] text-[#b7bdc6]">
              <input type="checkbox" checked={closeOpenPositionAtEnd} onChange={(event) => setCloseOpenPositionAtEnd(event.target.checked)} className="h-3.5 w-3.5 accent-[#fcd535]" />
              Đóng lệnh mở ở cuối dữ liệu
            </label>
          </div>
        )}
      </div>

      <div className="border-t border-[#2b3139] p-3 sm:p-4">
        <button type="button" onClick={() => void run()} disabled={running || !entryScript || library.length === 0} className="ui-pressable inline-flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[#fcd535] px-4 text-xs font-semibold text-[#181a20] disabled:cursor-not-allowed disabled:opacity-50">
          {running ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
          {running ? "Đang backtest…" : "Chạy Strategy Tester"}
        </button>

        {running && progress && (
          <div className="mt-3 border border-[#2b3139] bg-[#0b0e11] p-3" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-3 text-[10px]">
              <span className="text-[#b7bdc6]">{progress.message}</span>
              <span className="font-mono text-[#5e6673]">{progress.completedSeries}/{progress.totalSeries}</span>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#2b3139]">
              <div className="h-full bg-[#fcd535] transition-[width] duration-300" style={{ width: `${progress.phase === "BUILDING_FACTS" ? 82 : progress.phase === "READY" ? 100 : Math.max(8, Math.round((progress.completedSeries / Math.max(1, progress.totalSeries)) * 72))}%` }} />
            </div>
          </div>
        )}
        {error && <p role="alert" className="ui-alert-enter mt-3 border border-[#522931] bg-[#321d23] px-3 py-2 text-[10px] text-[#f6465d]">{error}</p>}
      </div>

      {result && (
        <div className="border-t border-[#2b3139] bg-[#181a20]">
          <div className="grid grid-cols-2 border-b border-[#2b3139] sm:grid-cols-4 xl:grid-cols-8">
            {[
              ["Trades", result.totalTrades.toLocaleString("en-US")],
              ["Win rate", formatPercent(result.winRate, 1)],
              ["Net perf", formatPercent(result.netReturn, 2)],
              ["Ending equity", formatNumber(result.endingEquity, 2)],
              ["Max DD", formatPercent(result.maxDrawdown, 2)],
              ["Avg trade", formatPercent(stats?.avgReturn ?? 0, 2)],
              ["R/R", stats?.rewardRisk ? stats.rewardRisk.toFixed(2) : "—"],
              ["Expectancy", formatPercent(stats?.expectancy ?? 0, 2)],
            ].map(([label, value]) => (
              <div key={label} className="border-b border-r border-[#2b3139] p-3 last:border-r-0">
                <p className="text-[9px] text-[#5e6673]">{label}</p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#eaecef]">{value}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_280px]">
            <div className="min-w-0 border border-[#2b3139] bg-[#111318] p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#eaecef]">Equity curve</p>
                  <p className="mt-1 text-[9px] text-[#5e6673]">Compounding theo kết quả từng vị thế.</p>
                </div>
                {dataRange && <p className="text-right text-[9px] text-[#5e6673]">{formatCutoff(dataRange.start)} → {formatCutoff(dataRange.end)}<br />{dataRange.frames} cutoff đủ dữ liệu</p>}
              </div>
              <div className="mt-3 overflow-hidden rounded-[3px] border border-[#2b3139] bg-[#0b0e11]">
                {equity.length > 1 ? (
                  <svg viewBox="0 0 760 180" className="h-44 w-full" role="img" aria-label="Đường cong vốn Strategy Tester">
                    <polyline points={equityPointsValue} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" className="text-[#fcd535]" />
                  </svg>
                ) : (
                  <div className="flex h-44 items-center justify-center text-[10px] text-[#5e6673]">Chưa đủ giao dịch để dựng equity curve.</div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-2">
              {[
                ["Avg win", formatPercent(stats?.avgWin ?? 0)],
                ["Avg loss", formatPercent(stats?.avgLoss ?? 0)],
                ["Avg hold", `${formatNumber(stats?.averageBars ?? 0, 1)} bars`],
                ["Win streak", String(stats?.maxWinStreak ?? 0)],
                ["Loss streak", String(stats?.maxLossStreak ?? 0)],
                ["Evaluated", result.evaluatedCutoffs.toLocaleString("en-US")],
              ].map(([label, value]) => (
                <div key={label} className="border border-[#2b3139] bg-[#111318] p-3">
                  <p className="text-[9px] text-[#5e6673]">{label}</p>
                  <p className="mt-1 font-mono text-xs font-semibold text-[#b7bdc6]">{value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-[#2b3139] p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#eaecef]">Trades</p>
                <p className="mt-1 text-[9px] text-[#5e6673]">Entry/exit đều được giữ theo nguyên tắc next-bar-open.</p>
              </div>
              <button type="button" onClick={() => downloadTradesCsv(result)} className="ui-pressable inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-[#2b3139] px-2.5 text-[10px] text-[#b7bdc6] hover:text-[#eaecef]">
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Xuất CSV
              </button>
            </div>
            <div className="mt-3 overflow-x-auto border border-[#2b3139] bg-[#111318]">
              <table className="min-w-[820px] w-full text-left text-[10px]">
                <thead>
                  <tr className="bg-[#181a20] text-[#5e6673]">
                    <th className="px-2 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">Entry</th>
                    <th className="px-2 py-2 font-medium">Entry px</th>
                    <th className="px-2 py-2 font-medium">Exit</th>
                    <th className="px-2 py-2 font-medium">Exit px</th>
                    <th className="px-2 py-2 font-medium">Return</th>
                    <th className="px-2 py-2 font-medium">Bars</th>
                    <th className="px-2 py-2 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {result.trades.length > 0 ? result.trades.map((trade, index) => <TradeRow key={`${trade.signalCutoff}-${trade.entryTime}-${index}`} trade={trade} index={index} />) : (
                    <tr>
                      <td colSpan={8} className="px-3 py-8 text-center text-[#5e6673]">Không có trade nào trong cửa sổ test.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
