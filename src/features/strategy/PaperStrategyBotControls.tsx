import { useEffect, useMemo, useState } from "react";
import { timeframes, type Timeframe } from "@/data/tradingData";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { marketDataStore } from "@/features/market/market-data-store";
import type { DemoMarginMode } from "@/features/futures-demo/demoFuturesEngine";
import {
  armPaperStrategyBot,
  type PaperStrategyBotDirection,
} from "./paperStrategyBot";
import {
  clearPaperStrategyBotSession,
  loadPaperStrategyBotSession,
  paperStrategyBotSessionFromArm,
  savePaperStrategyBotSession,
  subscribePaperStrategyBotSession,
} from "./paperStrategyBotSession";
import { fourTabMarketSeriesKey } from "./smartChecklistStrategy";
import type { StrategyScript } from "./strategyScript";
import type { StrategyScriptLibraryEntry } from "./strategyScriptLibrary";

interface PaperStrategyBotControlsProps {
  snapshot: FourTabAnalysisSnapshot;
  selected?: StrategyScript;
  entries: readonly StrategyScriptLibraryEntry[];
}

function suggestedDirection(script?: StrategyScript): PaperStrategyBotDirection {
  return script?.entrySide === "SHORT" ? "SHORT" : "LONG";
}

function paperBotTimeframe(value: string): Timeframe | undefined {
  return timeframes.find((timeframe) => timeframe === value);
}

function eventLabel(type: string): string {
  switch (type) {
    case "ENTRY_SIGNAL": return "Entry signal";
    case "EXIT_SIGNAL": return "Exit signal";
    case "ENTRY_EXECUTED": return "Entry filled";
    case "EXIT_EXECUTED": return "Exit filled";
    case "MISSED_NEXT_OPEN": return "Missed next open";
    case "POSITION_ALREADY_CLOSED": return "Position already closed";
    case "ORDER_REJECTED": return "Order rejected";
    default: return type;
  }
}

export default function PaperStrategyBotControls({ snapshot, selected, entries }: PaperStrategyBotControlsProps) {
  const [direction, setDirection] = useState<PaperStrategyBotDirection>(() => suggestedDirection(selected));
  const [marginMode, setMarginMode] = useState<DemoMarginMode>("ISOLATED");
  const [leverage, setLeverage] = useState(5);
  const [margin, setMargin] = useState(100);
  const [exitScriptId, setExitScriptId] = useState("");
  const [sessionRevision, setSessionRevision] = useState(0);
  const [formError, setFormError] = useState<string>();
  const session = useMemo(() => {
    void sessionRevision;
    return loadPaperStrategyBotSession();
  }, [sessionRevision]);
  const exitEntries = useMemo(
    () => entries.filter(({ script }) => script.id !== selected?.id),
    [entries, selected?.id],
  );

  useEffect(() => subscribePaperStrategyBotSession(() => {
    setSessionRevision((revision) => revision + 1);
  }), []);

  useEffect(() => {
    if (selected?.entrySide === "LONG" || selected?.entrySide === "SHORT") setDirection(selected.entrySide);
    setFormError(undefined);
  }, [selected?.entrySide, selected?.id]);

  useEffect(() => {
    if (exitScriptId && !exitEntries.some(({ script }) => script.id === exitScriptId)) setExitScriptId("");
  }, [exitEntries, exitScriptId]);

  const arm = () => {
    setFormError(undefined);
    if (!selected) {
      setFormError("Chọn một saved Strategy Script trước khi arm bot.");
      return;
    }
    if (session) {
      setFormError("Đang có một Paper Strategy Bot active. Disarm bot hiện tại trước.");
      return;
    }
    const timeframe = paperBotTimeframe(snapshot.primaryTimeframe);
    const key = fourTabMarketSeriesKey(snapshot);
    if (!timeframe || !key) {
      setFormError("Không xác định được Binance market series cho snapshot hiện tại.");
      return;
    }
    const exitScript = exitEntries.find(({ script }) => script.id === exitScriptId)?.script;
    try {
      const result = armPaperStrategyBot({
        name: `${selected.name} · Paper`,
        symbol: snapshot.symbol,
        timeframe,
        direction,
        entryScript: selected,
        exitScript,
        marginMode,
        leverage,
        margin,
      }, snapshot, marketDataStore.getSnapshot(key));
      savePaperStrategyBotSession(paperStrategyBotSessionFromArm(result));
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Không thể arm Paper Strategy Bot.");
    }
  };

  const disarm = () => {
    clearPaperStrategyBotSession();
    setFormError(undefined);
  };

  const latestEvent = session?.events.at(-1);
  const stateLabel = session?.state.positionId
    ? "POSITION OPEN"
    : session?.state.pending
      ? `WAIT ${session.state.pending.kind}`
      : "ARMED";

  return (
    <details className="mt-3 rounded-[5px] border border-[#2b3139] bg-[#111318]">
      <summary className="cursor-pointer select-none px-3 py-2.5 text-[10px] font-semibold text-[#b7bdc6]">
        Paper Strategy Bot {session ? `· ${stateLabel}` : ""}
      </summary>
      <div className="border-t border-[#2b3139] p-3">
        {session ? (
          <div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold text-[#eaecef]">{session.bot.name}</p>
                <p className="mt-1 text-[9px] text-[#848e9c]">
                  {session.bot.symbol} · {session.bot.timeframe} · {session.bot.direction} · {session.bot.marginMode} · {session.bot.leverage}x · margin {session.bot.margin.toLocaleString("en-US")}
                </p>
              </div>
              <span className={`rounded-[3px] px-2 py-1 text-[9px] font-semibold ${session.error ? "bg-[#321d23] text-[#f6465d]" : "bg-[#12382b] text-[#0ecb81]"}`}>
                {session.error ? "ERROR" : stateLabel}
              </span>
            </div>
            <div className="mt-2 grid gap-1 text-[9px] text-[#5e6673] sm:grid-cols-2">
              <span>Entry: {session.bot.entryScript.name}</span>
              <span>Exit: {session.bot.exitScript?.name ?? "Manual / none"}</span>
              <span>Last cutoff: {session.state.lastEvaluatedCutoff}</span>
              <span>Armed cutoff: {session.bot.armedAtCutoff}</span>
            </div>
            {latestEvent && (
              <p className="mt-2 rounded-[3px] border border-[#2b3139] px-2 py-1.5 text-[9px] text-[#848e9c]">
                {eventLabel(latestEvent.type)}{latestEvent.executionPrice ? ` · ${latestEvent.executionPrice.toLocaleString("en-US")}` : ""}
              </p>
            )}
            {session.error && <p role="alert" className="mt-2 text-[9px] leading-4 text-[#f6465d]">{session.error}</p>}
            <button
              type="button"
              onClick={disarm}
              className="mt-3 h-8 rounded-[4px] border border-[#5b2631] px-3 text-[9px] font-semibold text-[#f6465d] hover:bg-[#321d23]"
            >
              Disarm bot
            </button>
            <p className="mt-2 text-[8px] leading-4 text-[#5e6673]">Disarm chỉ dừng Strategy Bot; vị thế paper đang mở không bị đóng tự động.</p>
          </div>
        ) : (
          <div>
            <p className="text-[9px] leading-4 text-[#5e6673]">Bot chỉ dùng Paper Futures và khớp tại open của đúng nến primary kế tiếp. Không dùng live mark để thay giá thực thi.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[8px] uppercase tracking-wide text-[#848e9c]">Direction</span>
                <select
                  aria-label="Paper Strategy Bot direction"
                  value={direction}
                  disabled={selected?.entrySide === "LONG" || selected?.entrySide === "SHORT"}
                  onChange={(event) => setDirection(event.target.value as PaperStrategyBotDirection)}
                  className="h-8 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2 text-[10px] text-[#eaecef] disabled:opacity-60"
                >
                  <option value="LONG">LONG</option>
                  <option value="SHORT">SHORT</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[8px] uppercase tracking-wide text-[#848e9c]">Exit script</span>
                <select
                  aria-label="Paper Strategy Bot exit script"
                  value={exitScriptId}
                  onChange={(event) => setExitScriptId(event.target.value)}
                  className="h-8 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2 text-[10px] text-[#eaecef]"
                >
                  <option value="">Không dùng exit script</option>
                  {exitEntries.map(({ script }) => <option key={script.id} value={script.id}>{`Exit · ${script.name}`}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[8px] uppercase tracking-wide text-[#848e9c]">Margin mode</span>
                <select
                  aria-label="Paper Strategy Bot margin mode"
                  value={marginMode}
                  onChange={(event) => setMarginMode(event.target.value as DemoMarginMode)}
                  className="h-8 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2 text-[10px] text-[#eaecef]"
                >
                  <option value="ISOLATED">ISOLATED</option>
                  <option value="CROSS">CROSS</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block text-[8px] uppercase tracking-wide text-[#848e9c]">Leverage</span>
                  <input
                    aria-label="Paper Strategy Bot leverage"
                    type="number"
                    min={1}
                    max={125}
                    step={1}
                    value={leverage}
                    onChange={(event) => setLeverage(Number(event.target.value))}
                    className="h-8 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2 text-[10px] text-[#eaecef]"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[8px] uppercase tracking-wide text-[#848e9c]">Margin</span>
                  <input
                    aria-label="Paper Strategy Bot margin"
                    type="number"
                    min={0.01}
                    step={1}
                    value={margin}
                    onChange={(event) => setMargin(Number(event.target.value))}
                    className="h-8 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2 text-[10px] text-[#eaecef]"
                  />
                </label>
              </div>
            </div>
            <button
              type="button"
              onClick={arm}
              disabled={!selected}
              className="mt-3 h-8 rounded-[4px] bg-[#fcd535] px-3 text-[9px] font-semibold text-[#181a20] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Arm Paper Bot
            </button>
            {!selected && <p className="mt-2 text-[8px] text-[#5e6673]">Chọn saved Strategy Script phía trên để cấu hình entry.</p>}
          </div>
        )}
        {formError && <p role="alert" className="mt-2 text-[9px] leading-4 text-[#f6465d]">{formError}</p>}
      </div>
    </details>
  );
}
