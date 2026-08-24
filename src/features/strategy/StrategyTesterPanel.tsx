import { useEffect, useMemo, useRef, useState } from "react";
import {
  BINANCE_REST_CLOSE_SAFETY_MARGIN_MS,
  fetchFuturesContracts,
  type BinanceFuturesContract,
} from "@/api/binanceFutures";
import { timeframes, type Timeframe } from "@/data/tradingData";
import { buildProtectedHistoricalFactFrames, type HistoricalFactFrameDiagnostics } from "./historicalFactFrames";
import {
  loadStrategyHistoricalSeries,
  STRATEGY_TESTER_MAX_DEPTH_BARS,
  STRATEGY_TESTER_MIN_DEPTH_BARS,
  strategyTesterTimeframeSupported,
  type StrategyHistoricalLoadProgress,
} from "./strategyHistoricalLoader";
import {
  loadStrategyScriptLibrary,
  STRATEGY_SCRIPT_LIBRARY_EVENT,
} from "./strategyScriptLibrary";
import type { StrategyScript } from "./strategyScript";
import {
  BUILT_IN_TESTER_STRATEGIES,
  strategyScriptCompatibleWithFourTabTester,
} from "./strategyTesterPresets";
import {
  runStrategyTester,
  type StrategyTesterDirection,
  type StrategyTesterResult,
} from "./strategyTester";

const TESTABLE_TIMEFRAMES = timeframes.filter(strategyTesterTimeframeSupported);
const PRESET_IDS = new Set(BUILT_IN_TESTER_STRATEGIES.map((script) => script.id));
const INITIAL_EQUITY = 10_000;

interface TesterRunSnapshot {
  result: StrategyTesterResult;
  diagnostics: HistoricalFactFrameDiagnostics;
  loadedBars: Readonly<Record<string, number>>;
  requestedDepthBars: number;
  actualDepthBars: number;
  oosPercent: number;
  oosStartCutoff: number;
}

function numberValue(raw: string, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(2)}%`;
}

function localDateTime(value: number): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

function isAbortError(error: unknown): boolean {
  return error !== null
    && typeof error === "object"
    && "name" in error
    && (error as { name?: unknown }).name === "AbortError";
}

function strategyOptionsFromLibrary(): StrategyScript[] {
  const savedCompatible = loadStrategyScriptLibrary()
    .map(({ script }) => script)
    .filter(strategyScriptCompatibleWithFourTabTester)
    .filter((script) => !PRESET_IDS.has(script.id));
  return [...BUILT_IN_TESTER_STRATEGIES, ...savedCompatible];
}

function defaultEntryId(direction: StrategyTesterDirection): string {
  return direction === "LONG" ? "tester-route-long-v1" : "tester-route-short-v1";
}

function defaultExitId(direction: StrategyTesterDirection): string {
  return direction === "LONG" ? "tester-exit-long-on-short-v1" : "tester-exit-short-on-long-v1";
}

export default function StrategyTesterPanel() {
  const [contracts, setContracts] = useState<readonly BinanceFuturesContract[]>([]);
  const [contractsLoading, setContractsLoading] = useState(true);
  const [contractsError, setContractsError] = useState<string>();
  const [apiSymbol, setApiSymbol] = useState("");
  const [primaryTimeframe, setPrimaryTimeframe] = useState<Timeframe>("1H");
  const [direction, setDirection] = useState<StrategyTesterDirection>("LONG");
  const [depthBars, setDepthBars] = useState(120);
  const [oosPercent, setOosPercent] = useState(30);
  const [feePercent, setFeePercent] = useState(0.04);
  const [slippagePercent, setSlippagePercent] = useState(0.02);
  const [maxBarsInTrade, setMaxBarsInTrade] = useState(12);
  const [scripts, setScripts] = useState<StrategyScript[]>(strategyOptionsFromLibrary);
  const [entryScriptId, setEntryScriptId] = useState(defaultEntryId("LONG"));
  const [exitScriptId, setExitScriptId] = useState(defaultExitId("LONG"));
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<StrategyHistoricalLoadProgress>();
  const [runError, setRunError] = useState<string>();
  const [snapshot, setSnapshot] = useState<TesterRunSnapshot>();
  const runAbort = useRef<AbortController>();

  const selectedContract = useMemo(
    () => contracts.find((contract) => contract.apiSymbol === apiSymbol),
    [apiSymbol, contracts],
  );
  const entryScripts = useMemo(
    () => scripts.filter((script) => script.entrySide === "BOTH" || script.entrySide === direction),
    [direction, scripts],
  );
  const selectedEntryScript = entryScripts.find((script) => script.id === entryScriptId);
  const selectedExitScript = scripts.find((script) => script.id === exitScriptId);

  useEffect(() => {
    let disposed = false;
    setContractsLoading(true);
    setContractsError(undefined);
    void fetchFuturesContracts()
      .then((nextContracts) => {
        if (disposed) return;
        setContracts(nextContracts);
        setApiSymbol((current) => {
          if (current && nextContracts.some((contract) => contract.apiSymbol === current)) return current;
          return nextContracts.find((contract) => contract.apiSymbol === "BTCUSDT")?.apiSymbol
            ?? nextContracts[0]?.apiSymbol
            ?? "";
        });
      })
      .catch((error: unknown) => {
        if (!disposed) setContractsError(error instanceof Error ? error.message : "Không tải được danh mục Binance Futures.");
      })
      .finally(() => {
        if (!disposed) setContractsLoading(false);
      });
    return () => { disposed = true; };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const refresh = () => setScripts(strategyOptionsFromLibrary());
    window.addEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, refresh);
    return () => window.removeEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, refresh);
  }, []);

  useEffect(() => () => runAbort.current?.abort(), []);

  useEffect(() => {
    if (!entryScripts.some((script) => script.id === entryScriptId)) {
      setEntryScriptId(entryScripts.find((script) => script.id === defaultEntryId(direction))?.id ?? entryScripts[0]?.id ?? "");
    }
  }, [direction, entryScriptId, entryScripts]);

  const changeDirection = (next: StrategyTesterDirection) => {
    setDirection(next);
    if (PRESET_IDS.has(entryScriptId)) setEntryScriptId(defaultEntryId(next));
    if (!exitScriptId || PRESET_IDS.has(exitScriptId)) setExitScriptId(defaultExitId(next));
    setSnapshot(undefined);
    setRunError(undefined);
  };

  const run = async () => {
    if (!selectedContract || !selectedEntryScript) {
      setRunError("Chọn hợp đồng và Entry Strategy Script hợp lệ trước khi chạy.");
      return;
    }
    if (depthBars < STRATEGY_TESTER_MIN_DEPTH_BARS || depthBars > STRATEGY_TESTER_MAX_DEPTH_BARS) {
      setRunError(`Độ sâu phải từ ${STRATEGY_TESTER_MIN_DEPTH_BARS} đến ${STRATEGY_TESTER_MAX_DEPTH_BARS} nến.`);
      return;
    }
    if (oosPercent < 0 || oosPercent > 100) {
      setRunError("OOS phải nằm trong khoảng 0–100%.");
      return;
    }
    if (feePercent < 0 || slippagePercent < 0 || feePercent >= 100 || slippagePercent >= 100) {
      setRunError("Phí và slippage phải từ 0 đến dưới 100% mỗi phía.");
      return;
    }
    if (!Number.isSafeInteger(maxBarsInTrade) || maxBarsInTrade < 1 || maxBarsInTrade > 10_000) {
      setRunError("Max bars/trade phải là số nguyên từ 1 đến 10.000.");
      return;
    }

    runAbort.current?.abort();
    const controller = new AbortController();
    runAbort.current = controller;
    setRunning(true);
    setProgress(undefined);
    setRunError(undefined);
    setSnapshot(undefined);

    try {
      const history = await loadStrategyHistoricalSeries({
        apiSymbol: selectedContract.apiSymbol,
        primaryTimeframe,
        depthBars,
        endTime: Date.now() - BINANCE_REST_CLOSE_SAFETY_MARGIN_MS,
        signal: controller.signal,
        onProgress: setProgress,
      });
      if (controller.signal.aborted) return;

      const oosStartIndex = oosPercent <= 0
        ? 0
        : Math.min(
          history.testCutoffs.length - 1,
          Math.max(0, Math.floor(history.testCutoffs.length * (1 - oosPercent / 100))),
        );
      const oosStartCutoff = history.testCutoffs[oosStartIndex];
      const endCutoff = history.testCutoffs.at(-1);
      if (oosStartCutoff === undefined || endCutoff === undefined) throw new Error("Không xác định được cửa sổ kiểm thử đóng nến.");

      const historical = buildProtectedHistoricalFactFrames({
        symbol: selectedContract.apiSymbol,
        timeframe: primaryTimeframe,
        tickSize: selectedContract.tickSize,
        seriesByTimeframe: history.seriesByTimeframe,
        startCutoff: oosStartCutoff,
        endCutoff,
      });
      if (historical.frames.length === 0) {
        throw new Error(
          `Không tạo được protected fact frame. unavailable=${historical.diagnostics.skippedUnavailable}, protected=${historical.diagnostics.skippedProtectedIncomplete}, mtf=${historical.diagnostics.skippedMtfIncomplete}.`,
        );
      }

      const result = runStrategyTester({
        symbol: selectedContract.apiSymbol,
        timeframe: primaryTimeframe,
        direction,
        entryScript: selectedEntryScript,
        exitScript: selectedExitScript,
        tradeCostPercentPerSide: feePercent,
        slippagePercentPerSide: slippagePercent,
        maxBarsInTrade,
        initialEquity: INITIAL_EQUITY,
        testStartCutoff: oosStartCutoff,
        closeOpenPositionAtEnd: true,
      }, historical.bars, historical.frames);

      setSnapshot({
        result,
        diagnostics: historical.diagnostics,
        loadedBars: Object.freeze(Object.fromEntries(
          Object.entries(history.seriesByTimeframe).map(([timeframe, candles]) => [timeframe, candles.length]),
        )),
        requestedDepthBars: depthBars,
        actualDepthBars: history.actualDepthBars,
        oosPercent,
        oosStartCutoff,
      });
    } catch (error) {
      if (!controller.signal.aborted && !isAbortError(error)) {
        setRunError(error instanceof Error ? error.message : "Strategy Tester thất bại.");
      }
    } finally {
      if (runAbort.current === controller) runAbort.current = undefined;
      if (!controller.signal.aborted) setRunning(false);
      else setRunning(false);
    }
  };

  const cancel = () => runAbort.current?.abort();
  const result = snapshot?.result;

  return (
    <details open className="group border-t border-[#2b3139] bg-[#0b0e11]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 text-xs font-medium text-[#eaecef] sm:px-4">
        <span>Strategy Tester · protected history</span>
        <span aria-hidden="true" className="text-base text-[#5e6673] transition-transform group-open:rotate-45">+</span>
      </summary>
      <div className="border-t border-[#2b3139] px-3 py-3 sm:px-4">
        <p className="max-w-4xl text-[10px] leading-5 text-[#848e9c]">
          Chỉ dùng nến đã đóng. Mọi lower/primary/higher/Daily series được cắt tại cùng candle cutoff; tín hiệu chỉ khớp lệnh ở open của nến kế tiếp. Không dùng nến tương lai.
        </p>

        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Hợp đồng
            <select
              value={apiSymbol}
              disabled={contractsLoading || running}
              onChange={(event) => { setApiSymbol(event.target.value); setSnapshot(undefined); }}
              className="h-9 min-w-0 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50"
            >
              {!apiSymbol && <option value="">{contractsLoading ? "Đang tải…" : "Chọn hợp đồng"}</option>}
              {contracts.map((contract) => (
                <option key={contract.apiSymbol} value={contract.apiSymbol}>{contract.displaySymbol} · {contract.apiSymbol}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Timeframe
            <select value={primaryTimeframe} disabled={running} onChange={(event) => { setPrimaryTimeframe(event.target.value as Timeframe); setSnapshot(undefined); }} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50">
              {TESTABLE_TIMEFRAMES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Hướng
            <select value={direction} disabled={running} onChange={(event) => changeDirection(event.target.value as StrategyTesterDirection)} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50">
              <option value="LONG">LONG</option>
              <option value="SHORT">SHORT</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Depth · primary bars
            <input type="number" min={STRATEGY_TESTER_MIN_DEPTH_BARS} max={STRATEGY_TESTER_MAX_DEPTH_BARS} value={depthBars} disabled={running} onChange={(event) => setDepthBars(Math.trunc(numberValue(event.target.value, depthBars)))} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50" />
          </label>
        </div>

        <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            OOS · % cuối cửa sổ
            <input type="number" min={0} max={100} step={5} value={oosPercent} disabled={running} onChange={(event) => setOosPercent(numberValue(event.target.value, oosPercent))} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50" />
          </label>
          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Phí mỗi phía · %
            <input type="number" min={0} max={99} step={0.01} value={feePercent} disabled={running} onChange={(event) => setFeePercent(numberValue(event.target.value, feePercent))} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50" />
          </label>
          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Slippage mỗi phía · %
            <input type="number" min={0} max={99} step={0.01} value={slippagePercent} disabled={running} onChange={(event) => setSlippagePercent(numberValue(event.target.value, slippagePercent))} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50" />
          </label>
          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Max bars / trade
            <input type="number" min={1} max={10_000} value={maxBarsInTrade} disabled={running} onChange={(event) => setMaxBarsInTrade(Math.trunc(numberValue(event.target.value, maxBarsInTrade)))} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50" />
          </label>
        </div>

        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Entry Strategy Script
            <select value={entryScriptId} disabled={running || entryScripts.length === 0} onChange={(event) => { setEntryScriptId(event.target.value); setSnapshot(undefined); }} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50">
              {entryScripts.map((script) => <option key={script.id} value={script.id}>{script.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[9px] text-[#848e9c]">
            Exit Strategy Script
            <select value={exitScriptId} disabled={running} onChange={(event) => { setExitScriptId(event.target.value); setSnapshot(undefined); }} className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535] disabled:opacity-50">
              <option value="">Không dùng · chỉ Max bars / end-of-data</option>
              {scripts.map((script) => <option key={script.id} value={script.id}>{script.name}</option>)}
            </select>
          </label>
        </div>

        {contractsError && <p role="alert" className="mt-3 rounded-[3px] border border-[#5b2730] bg-[#2b151a] px-3 py-2 text-[10px] text-[#f6465d]">{contractsError}</p>}
        {runError && <p role="alert" className="mt-3 rounded-[3px] border border-[#5b2730] bg-[#2b151a] px-3 py-2 text-[10px] text-[#f6465d]">{runError}</p>}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={running || contractsLoading || !selectedContract || !selectedEntryScript} onClick={() => { void run(); }} className="ui-pressable h-9 rounded-[3px] bg-[#fcd535] px-4 text-xs font-semibold text-[#181a20] disabled:cursor-not-allowed disabled:opacity-50">
            {running ? "Đang backtest…" : "Chạy Strategy Tester"}
          </button>
          {running && <button type="button" onClick={cancel} className="ui-pressable h-9 rounded-[3px] border border-[#474d57] px-3 text-xs text-[#b7bdc6]">Hủy</button>}
          {progress && <span role="status" className="text-[10px] text-[#848e9c]">{progress.timeframe}: {progress.loadedBars}/{progress.estimatedBars} nến dự kiến</span>}
          {!running && selectedContract && <span className="text-[10px] text-[#5e6673]">tick {selectedContract.tickSize} · metadata lấy động từ Binance</span>}
        </div>

        {snapshot && result && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[3px] border border-[#2b3139] bg-[#2b3139] sm:grid-cols-4 lg:grid-cols-8">
              {[
                ["Trades", String(result.totalTrades)],
                ["Win rate", percent(result.winRate)],
                ["Net return", percent(result.netReturn)],
                ["Max DD", percent(result.maxDrawdown)],
                ["Equity", result.endingEquity.toFixed(2)],
                ["Cutoffs", String(result.evaluatedCutoffs)],
                ["Frames", String(snapshot.diagnostics.emittedFrames)],
                ["OOS", `${snapshot.oosPercent}%`],
              ].map(([label, value]) => (
                <div key={label} className="bg-[#181a20] px-3 py-2">
                  <p className="text-[9px] uppercase tracking-wide text-[#5e6673]">{label}</p>
                  <p className="mt-1 text-xs font-semibold text-[#eaecef]">{value}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-2 lg:grid-cols-2">
              <div className="rounded-[3px] border border-[#2b3139] bg-[#181a20] px-3 py-2 text-[10px] leading-5 text-[#848e9c]">
                <p className="font-medium text-[#b7bdc6]">Data / provenance</p>
                <p>Depth: {snapshot.actualDepthBars}/{snapshot.requestedDepthBars} primary bars · OOS từ {localDateTime(snapshot.oosStartCutoff)}</p>
                <p>Loaded: {Object.entries(snapshot.loadedBars).map(([item, count]) => `${item}=${count}`).join(" · ")}</p>
                <p>Skipped: unavailable={snapshot.diagnostics.skippedUnavailable} · protected={snapshot.diagnostics.skippedProtectedIncomplete} · mtf={snapshot.diagnostics.skippedMtfIncomplete}</p>
                <p className="truncate" title={result.testerId}>testerId: {result.testerId}</p>
                <p className="truncate" title={result.dataHash}>dataHash: {result.dataHash}</p>
              </div>
              <div className="rounded-[3px] border border-[#2b3139] bg-[#181a20] px-3 py-2 text-[10px] leading-5 text-[#848e9c]">
                <p className="font-medium text-[#b7bdc6]">Execution contract</p>
                <p>{direction} · phí {feePercent}%/side · slippage {slippagePercent}%/side · max {maxBarsInTrade} bars</p>
                <p>Entry hash: <span className="break-all">{result.entryScriptHash}</span></p>
                <p>Exit hash: <span className="break-all">{result.exitScriptHash ?? "none"}</span></p>
                <p>Tín hiệu cuối không có next-open bị bỏ: {result.skippedEntrySignalsWithoutNextBar}</p>
              </div>
            </div>

            <div className="overflow-hidden rounded-[3px] border border-[#2b3139] bg-[#181a20]">
              <div className="flex items-center justify-between border-b border-[#2b3139] px-3 py-2">
                <p className="text-[10px] font-medium text-[#b7bdc6]">Trades gần nhất</p>
                <span className="text-[9px] text-[#5e6673]">hiển thị tối đa 20</span>
              </div>
              {result.trades.length === 0 ? (
                <p className="px-3 py-4 text-[10px] text-[#848e9c]">Không có trade trong cửa sổ kiểm thử này. Đây là kết quả hợp lệ, không tự nới điều kiện.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-[10px]">
                    <thead className="bg-[#111318] text-[#5e6673]"><tr><th className="px-3 py-2">Entry</th><th className="px-3 py-2">Exit</th><th className="px-3 py-2">Bars</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2">Net</th><th className="px-3 py-2">PnL</th></tr></thead>
                    <tbody className="divide-y divide-[#2b3139]">
                      {result.trades.slice(-20).reverse().map((trade) => (
                        <tr key={`${trade.entryTime}:${trade.exitTime}:${trade.entryEvaluationId}`} className="text-[#b7bdc6]">
                          <td className="whitespace-nowrap px-3 py-2">{localDateTime(trade.entryTime)} · {trade.entryPrice.toFixed(selectedContract?.pricePrecision ?? 2)}</td>
                          <td className="whitespace-nowrap px-3 py-2">{localDateTime(trade.exitTime)} · {trade.exitPrice.toFixed(selectedContract?.pricePrecision ?? 2)}</td>
                          <td className="px-3 py-2">{trade.barsHeld}</td>
                          <td className="px-3 py-2">{trade.exitReason}</td>
                          <td className={`px-3 py-2 font-medium ${trade.netReturn > 0 ? "text-[#0ecb81]" : trade.netReturn < 0 ? "text-[#f6465d]" : "text-[#b7bdc6]"}`}>{percent(trade.netReturn)}</td>
                          <td className={`px-3 py-2 ${trade.pnl > 0 ? "text-[#0ecb81]" : trade.pnl < 0 ? "text-[#f6465d]" : "text-[#b7bdc6]"}`}>{trade.pnl.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
