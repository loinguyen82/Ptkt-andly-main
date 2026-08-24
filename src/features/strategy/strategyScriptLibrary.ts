import { SCANNER_STRATEGY_FACTS } from "@/features/scanner/scannerStrategy";
import {
  validateStrategyScript,
  type StrategyScript,
} from "./strategyScript";

const LIBRARY_KEY = "spidertrade-strategy-script-library-v1";
const SELECTED_KEY = "spidertrade-scanner-strategy-selection-v1";
export const SCANNER_STRATEGY_SELECTION_EVENT = "spidertrade:scanner-strategy-selection";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StrategyScriptLibraryEntry {
  script: StrategyScript;
  source: "BUILT_IN" | "SAVED";
}

export const BUILT_IN_SCANNER_STRATEGIES: readonly StrategyScript[] = [
  {
    version: 1,
    id: "scanner-confirmed-reaction-v1",
    name: "Phản ứng đã xác nhận",
    description: "Giữ các vùng có điểm Trendline từ 70, ít nhất 2 phản ứng xác nhận và 3 lần chạm.",
    mode: "ALL",
    entrySide: "BOTH",
    timeframePolicy: "PRIMARY",
    conditions: [
      {
        id: "score-70",
        label: "Điểm Trendline ≥ 70",
        fact: SCANNER_STRATEGY_FACTS.score,
        operator: "GTE",
        value: 70,
        required: true,
      },
      {
        id: "reactions-2",
        label: "Ít nhất 2 phản ứng xác nhận",
        fact: SCANNER_STRATEGY_FACTS.confirmedReactions,
        operator: "GTE",
        value: 2,
        required: true,
      },
      {
        id: "touches-3",
        label: "Ít nhất 3 lần chạm",
        fact: SCANNER_STRATEGY_FACTS.touches,
        operator: "GTE",
        value: 3,
        required: true,
      },
    ],
  },
] as const;

function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function validSavedScripts(value: unknown): StrategyScript[] {
  if (!Array.isArray(value)) return [];
  const scripts: StrategyScript[] = [];
  const ids = new Set(BUILT_IN_SCANNER_STRATEGIES.map((script) => script.id));

  for (const candidate of value) {
    if (!candidate || typeof candidate !== "object") continue;
    const script = candidate as StrategyScript;
    if (script.version !== 1 || validateStrategyScript(script).length > 0 || ids.has(script.id)) continue;
    ids.add(script.id);
    scripts.push(script);
  }
  return scripts;
}

export function loadSavedStrategyScripts(storage?: StorageLike): StrategyScript[] {
  const target = resolveStorage(storage);
  if (!target) return [];
  try {
    return validSavedScripts(JSON.parse(target.getItem(LIBRARY_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function saveStrategyScripts(scripts: readonly StrategyScript[], storage?: StorageLike): void {
  const target = resolveStorage(storage);
  if (!target) return;
  const valid = validSavedScripts(scripts);
  try {
    target.setItem(LIBRARY_KEY, JSON.stringify(valid));
  } catch {
    // Persistence is best-effort. Invalid/unavailable browser storage must not break Scanner.
  }
}

export function loadStrategyScriptLibrary(storage?: StorageLike): StrategyScriptLibraryEntry[] {
  return [
    ...BUILT_IN_SCANNER_STRATEGIES.map((script) => ({ script, source: "BUILT_IN" as const })),
    ...loadSavedStrategyScripts(storage).map((script) => ({ script, source: "SAVED" as const })),
  ];
}

export function loadSelectedScannerStrategyId(storage?: StorageLike): string | undefined {
  const target = resolveStorage(storage);
  if (!target) return undefined;
  try {
    const id = target.getItem(SELECTED_KEY)?.trim();
    return id || undefined;
  } catch {
    return undefined;
  }
}

export function saveSelectedScannerStrategyId(id: string | undefined, storage?: StorageLike): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.setItem(SELECTED_KEY, id?.trim() ?? "");
    if (!storage && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(SCANNER_STRATEGY_SELECTION_EVENT, { detail: id?.trim() || undefined }));
    }
  } catch {
    // Persistence is best-effort.
  }
}

export function resolveSelectedScannerStrategy(
  entries: readonly StrategyScriptLibraryEntry[],
  selectedId: string | undefined,
): StrategyScript | undefined {
  if (!selectedId) return undefined;
  return entries.find(({ script }) => script.id === selectedId)?.script;
}
