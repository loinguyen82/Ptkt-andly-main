import { useEffect, useState } from "react";
import StrategyScriptManager from "@/features/strategy/StrategyScriptManager";
import {
  loadSelectedScannerStrategyId,
  loadStrategyScriptLibrary,
  saveSelectedScannerStrategyId,
  SCANNER_STRATEGY_SELECTION_EVENT,
  STRATEGY_SCRIPT_LIBRARY_EVENT,
  type StrategyScriptLibraryEntry,
} from "@/features/strategy/strategyScriptLibrary";
import { scannerStrategyTimeframes, validateScannerStrategyScript } from "./scannerStrategy";

function scannerCompatibleEntries(): StrategyScriptLibraryEntry[] {
  return loadStrategyScriptLibrary().filter(({ script }) => (
    script.conditions.length > 0 && validateScannerStrategyScript(script).length === 0
  ));
}

export default function ScannerStrategySelector() {
  const [entries, setEntries] = useState(scannerCompatibleEntries);
  const [selectedId, setSelectedId] = useState(() => loadSelectedScannerStrategyId() ?? "");
  const selected = entries.find(({ script }) => script.id === selectedId);
  const selectedFrames = selected ? scannerStrategyTimeframes(selected.script) : [];

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onLibraryChange = () => setEntries(scannerCompatibleEntries());
    const onSelectionChange = () => setSelectedId(loadSelectedScannerStrategyId() ?? "");
    window.addEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, onLibraryChange);
    window.addEventListener(SCANNER_STRATEGY_SELECTION_EVENT, onSelectionChange);
    return () => {
      window.removeEventListener(STRATEGY_SCRIPT_LIBRARY_EVENT, onLibraryChange);
      window.removeEventListener(SCANNER_STRATEGY_SELECTION_EVENT, onSelectionChange);
    };
  }, []);

  useEffect(() => {
    if (selectedId && !entries.some(({ script }) => script.id === selectedId)) {
      saveSelectedScannerStrategyId(undefined);
      setSelectedId("");
    }
  }, [entries, selectedId]);

  const onChange = (nextId: string) => {
    const normalized = nextId || undefined;
    saveSelectedScannerStrategyId(normalized);
    setSelectedId(nextId);
  };

  return (
    <section className="border-b border-[#2b3139] bg-[#111318] px-3 py-3 sm:px-4" aria-labelledby="scanner-strategy-title">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h3 id="scanner-strategy-title" className="text-[10px] font-medium uppercase tracking-wide text-[#848e9c]">Strategy Script</h3>
          <p className="mt-1 text-[10px] text-[#5e6673]">Có thể ghép điều kiện tối đa 3 khung thời gian trong cùng một lần quét; Scanner vẫn chỉ chạy khi bạn bấm quét.</p>
        </div>
        <label className="flex min-w-56 flex-col gap-1 text-[9px] text-[#848e9c]">
          Bộ lọc đã lưu
          <select
            aria-label="Bộ lọc Strategy Script cho Scanner"
            value={selectedId}
            onChange={(event) => onChange(event.target.value)}
            className="h-9 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-2 text-xs text-[#eaecef] outline-none focus:border-[#fcd535]"
          >
            <option value="">Không dùng Strategy Script</option>
            {entries.map(({ script, source }) => (
              <option key={script.id} value={script.id}>{script.name}{source === "SAVED" ? " · đã lưu" : " · mẫu"}</option>
            ))}
          </select>
        </label>
      </div>
      {selected && (
        <div className="mt-2 rounded-[3px] border border-[#2b3139] bg-[#181a20] px-3 py-2 text-[10px] text-[#848e9c]">
          <span className="font-medium text-[#b7bdc6]">{selected.script.name}</span>
          {selected.script.description ? <span> · {selected.script.description}</span> : null}
          <span> · {selected.script.conditions.length} điều kiện · {selected.script.mode} · {selected.script.entrySide}</span>
          {selectedFrames.length > 0 ? <span> · {selectedFrames.join(" + ")}</span> : null}
        </div>
      )}
      <StrategyScriptManager />
    </section>
  );
}
