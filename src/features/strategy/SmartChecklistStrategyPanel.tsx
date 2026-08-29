import { useEffect, useMemo, useState } from "react";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import { buildSmartChecklist, type SmartChecklistStatus } from "@/features/analysis/smartChecklist";
import StrategyScriptAlertControls from "@/alerts/StrategyScriptAlertControls";
import PaperStrategyBotControls from "./PaperStrategyBotControls";
import {
  loadStrategyScriptLibrary,
  STRATEGY_SCRIPT_LIBRARY_EVENT,
  type StrategyScriptLibraryEntry,
} from "./strategyScriptLibrary";
import { strategyScriptCompatibleWithFourTabFacts } from "./fourTabStrategyFacts";
import {
  evaluateFourTabStrategyScript,
  matchingClosedMarketClose,
} from "./smartChecklistStrategy";

interface SmartChecklistStrategyPanelProps {
  snapshot: FourTabAnalysisSnapshot;
}

const statusClass: Readonly<Record<SmartChecklistStatus, string>> = {
  PASS: "bg-[#12382b] text-[#0ecb81]",
  WAIT: "bg-[#3d3215] text-[#fcd535]",
  BLOCK: "bg-[#321d23] text-[#f6465d]",
};

function savedFourTabEntries(): StrategyScriptLibraryEntry[] {
  return loadStrategyScriptLibrary()
    .filter((entry) => entry.source === "SAVED")
    .filter(({ script }) => strategyScriptCompatibleWithFourTabFacts(script));
}

function hashShort(value: string): string {
  return value.length > 12 ? `${value.slice(0, 12)}…` : value;
}

export default function SmartChecklistStrategyPanel({ snapshot }: SmartChecklistStrategyPanelProps) {
  const [entries, setEntries] = useState<StrategyScriptLibraryEntry[]>(savedFourTabEntries);
  const [selectedId, setSelectedId] = useState("");
  const checklist = useMemo(() => buildSmartChecklist(snapshot), [snapshot]);
  const selected = useMemo(
    () => entries.find(({ script }) => script.id === selectedId)?.script,
    [entries, selectedId],
  );
  const closedMarketClose = useMemo(() => matchingClosedMarketClose(snapshot), [snapshot]);
  const evaluation = useMemo(() => {
    if (!selected || closedMarketClose === undefined) return undefined;
    return evaluateFourTabStrategyScript(selected, snapshot, closedMarketClose);
  }, [closedMarketClose, selected, snapshot]);

  useEffect(() => {
    const refresh = () => setEntries(savedFourTabEntries());
    window.addEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, refresh);
    return () => window.removeEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (selectedId && !entries.some(({ script }) => script.id === selectedId)) setSelectedId("");
  }, [entries, selectedId]);

  return (
    <section aria-labelledby="smart-checklist-title" className="rounded-[6px] border border-[#2b3139] bg-[#0b0e11] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="smart-checklist-title" className="text-xs font-semibold text-[#eaecef]">Smart Checklist</h3>
          <p className="mt-1 text-[10px] leading-4 text-[#5e6673]">Checklist nền chỉ đọc Four-Tab đã resolve. Saved Strategy Script dùng cùng evaluator/facts với Strategy Tester tại đúng cutoff nến đóng.</p>
        </div>
        <span className={`rounded-full px-2 py-1 text-[9px] font-semibold ${checklist.overall === "READY" ? "bg-[#12382b] text-[#0ecb81]" : checklist.overall === "BLOCKED" ? "bg-[#321d23] text-[#f6465d]" : "bg-[#3d3215] text-[#fcd535]"}`}>
          {checklist.overall} · {checklist.passed}/{checklist.total}
        </span>
      </div>

      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {checklist.items.map((item) => (
          <li key={item.id} className="rounded-[4px] border border-[#2b3139] bg-[#111318] p-2.5">
            <div className="flex items-start justify-between gap-2">
              <strong className="text-[10px] font-medium text-[#b7bdc6]">{item.label}</strong>
              <span className={`shrink-0 rounded-[3px] px-1.5 py-0.5 text-[8px] font-semibold ${statusClass[item.status]}`}>{item.status}</span>
            </div>
            <p className="mt-1 text-[9px] leading-4 text-[#5e6673]">{item.detail}</p>
          </li>
        ))}
      </ul>

      <div className="mt-3 border-t border-[#2b3139] pt-3">
        <label className="block">
          <span className="mb-1.5 block text-[9px] font-medium uppercase tracking-wide text-[#848e9c]">Saved Strategy Script · Four-Tab facts</span>
          <select
            aria-label="Saved Strategy Script cho Smart Checklist"
            value={selectedId}
            onChange={(event) => setSelectedId(event.target.value)}
            className="h-9 w-full rounded-[4px] border border-[#2b3139] bg-[#181a20] px-2.5 text-xs text-[#eaecef] outline-none focus:border-[#fcd535]"
          >
            <option value="">Không áp dụng saved script</option>
            {entries.map(({ script }) => <option key={script.id} value={script.id}>{script.name}</option>)}
          </select>
        </label>
        {entries.length === 0 && (
          <p className="mt-2 text-[9px] leading-4 text-[#5e6673]">Chưa có saved script tương thích Four-Tab. Script `scanner.*` không được đưa vào đây.</p>
        )}
      </div>

      {selected && closedMarketClose === undefined && (
        <div role="status" className="mt-3 rounded-[4px] border border-[#5b4819] bg-[#3d3215] px-3 py-2 text-[10px] leading-4 text-[#fcd535]">
          Chưa có đúng nến primary đã đóng tại cutoff {snapshot.asOfCloseTime}. Smart Checklist không dùng giá live hoặc candle lân cận để thay thế.
        </div>
      )}

      {selected && evaluation && (
        <div className="mt-3 rounded-[5px] border border-[#2b3139] bg-[#111318] p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold text-[#eaecef]">{selected.name}</p>
              <p className="mt-1 text-[9px] text-[#5e6673]">{selected.entrySide} · {selected.mode} · close {closedMarketClose.toLocaleString("en-US")}</p>
            </div>
            <span className={`rounded-[3px] px-2 py-1 text-[9px] font-semibold ${evaluation.ready ? "bg-[#12382b] text-[#0ecb81]" : evaluation.unknown > 0 ? "bg-[#3d3215] text-[#fcd535]" : "bg-[#321d23] text-[#f6465d]"}`}>
              {evaluation.ready ? "MATCH" : evaluation.unknown > 0 ? "UNKNOWN" : "NO MATCH"}
            </span>
          </div>
          <div className="mt-2 grid gap-2 text-[9px] sm:grid-cols-4">
            <span className="text-[#848e9c]">Pass <strong className="text-[#eaecef]">{evaluation.passed}/{evaluation.items.length}</strong></span>
            <span className="text-[#848e9c]">Unknown <strong className="text-[#eaecef]">{evaluation.unknown}</strong></span>
            <span className="text-[#848e9c]">Coverage <strong className="text-[#eaecef]">{(evaluation.coverage * 100).toFixed(0)}%</strong></span>
            <span className="text-[#848e9c]">Score <strong className="text-[#eaecef]">{(evaluation.score * 100).toFixed(0)}%</strong></span>
          </div>
          <ul className="mt-3 space-y-1.5">
            {evaluation.items.map((item) => (
              <li key={item.condition.id} className="flex items-center justify-between gap-2 rounded-[3px] border border-[#2b3139] px-2 py-1.5 text-[9px]">
                <span className="min-w-0 truncate text-[#b7bdc6]">{item.condition.label}</span>
                <span className={item.state === "PASS" ? "text-[#0ecb81]" : item.state === "FAIL" ? "text-[#f6465d]" : "text-[#fcd535]"}>{item.state}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid gap-1 font-mono text-[8px] text-[#5e6673] sm:grid-cols-2">
            <span title={evaluation.scriptHash}>script {hashShort(evaluation.scriptHash)}</span>
            <span title={evaluation.factsHash}>facts {hashShort(evaluation.factsHash)}</span>
            <span title={evaluation.evaluationId}>eval {hashShort(evaluation.evaluationId)}</span>
            <span>cutoff {evaluation.context.candleCutoff}</span>
          </div>
        </div>
      )}

      <StrategyScriptAlertControls snapshot={snapshot} selected={selected} evaluation={evaluation} />
      <PaperStrategyBotControls snapshot={snapshot} selected={selected} entries={entries} />
    </section>
  );
}
