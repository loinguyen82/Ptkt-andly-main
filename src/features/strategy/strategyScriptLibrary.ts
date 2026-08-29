import { SCANNER_STRATEGY_FACTS } from "@/features/scanner/scannerStrategy";
import {
  validateStrategyScript,
  type StrategyScript,
} from "./strategyScript";

const LIBRARY_KEY = "spidertrade-strategy-script-library-v1";
const SELECTED_KEY = "spidertrade-scanner-strategy-selection-v1";
export const SCANNER_STRATEGY_SELECTION_EVENT = "spidertrade:scanner-strategy-selection";
export const STRATEGY_SCRIPT_LIBRARY_EVENT = "spidertrade:strategy-script-library";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface StrategyScriptLibraryEntry {
  script: StrategyScript;
  source: "BUILT_IN" | "SAVED";
}

export interface StrategyScriptLibraryWriteResult {
  ok: boolean;
  issues: string[];
  script?: StrategyScript;
}

const mtfConfirmationConditions = [
  {
    id: "score-1h-70",
    label: "1H Trendline ≥ 70",
    fact: SCANNER_STRATEGY_FACTS.score,
    timeframe: "1H",
    operator: "GTE" as const,
    value: 70,
    required: true,
  },
  {
    id: "reaction-1h",
    label: "1H có phản ứng xác nhận",
    fact: SCANNER_STRATEGY_FACTS.confirmedReactions,
    timeframe: "1H",
    operator: "GTE" as const,
    value: 1,
    required: true,
  },
  {
    id: "score-4h-65",
    label: "4H Trendline ≥ 65",
    fact: SCANNER_STRATEGY_FACTS.score,
    timeframe: "4H",
    operator: "GTE" as const,
    value: 65,
    required: true,
  },
  {
    id: "reaction-4h",
    label: "4H có phản ứng xác nhận",
    fact: SCANNER_STRATEGY_FACTS.confirmedReactions,
    timeframe: "4H",
    operator: "GTE" as const,
    value: 1,
    required: true,
  },
] as const;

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
  {
    version: 1,
    id: "scanner-mtf-long-1h-4h-v1",
    name: "MTF Long · 1H + 4H",
    description: "Chỉ giữ symbol có vùng Long cùng chiều trên cả 1H và 4H.",
    mode: "ALL",
    entrySide: "LONG",
    timeframePolicy: "MULTI_TIMEFRAME",
    conditions: mtfConfirmationConditions.map((condition) => ({ ...condition })),
  },
  {
    version: 1,
    id: "scanner-mtf-short-1h-4h-v1",
    name: "MTF Short · 1H + 4H",
    description: "Chỉ giữ symbol có vùng Short cùng chiều trên cả 1H và 4H.",
    mode: "ALL",
    entrySide: "SHORT",
    timeframePolicy: "MULTI_TIMEFRAME",
    conditions: mtfConfirmationConditions.map((condition) => ({ ...condition })),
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

function notifyLibraryChanged(storage?: StorageLike): void {
  if (storage || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STRATEGY_SCRIPT_LIBRARY_EVENT));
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
    notifyLibraryChanged(storage);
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

function normalizedScriptId(id: string): string {
  return id.trim();
}

function scriptIdIssues(script: StrategyScript, previousId: string | undefined, storage?: StorageLike): string[] {
  const id = normalizedScriptId(script.id);
  if (BUILT_IN_SCANNER_STRATEGIES.some((builtIn) => builtIn.id === id)) return ["BUILT_IN_ID_COLLISION"];
  const duplicate = loadSavedStrategyScripts(storage).some((saved) => saved.id === id && saved.id !== previousId);
  return duplicate ? ["DUPLICATE_SCRIPT_ID"] : [];
}

export function upsertSavedStrategyScript(
  script: StrategyScript,
  previousId?: string,
  storage?: StorageLike,
): StrategyScriptLibraryWriteResult {
  const issues = [...validateStrategyScript(script), ...scriptIdIssues(script, previousId, storage)];
  if (issues.length > 0) return { ok: false, issues };

  const saved = loadSavedStrategyScripts(storage);
  const normalizedPreviousId = previousId?.trim();
  const next = normalizedPreviousId
    ? saved.filter((candidate) => candidate.id !== normalizedPreviousId)
    : saved.slice();
  next.push(script);
  saveStrategyScripts(next, storage);
  return { ok: true, issues: [], script };
}

function scriptIdSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "strategy";
}

export function suggestStrategyScriptId(name: string, storage?: StorageLike): string {
  const base = `${scriptIdSlug(name)}-v1`;
  const used = new Set(loadStrategyScriptLibrary(storage).map(({ script }) => script.id));
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

export function cloneStrategyScriptForSave(
  source: StrategyScript,
  storage?: StorageLike,
): StrategyScriptLibraryWriteResult {
  const clone: StrategyScript = {
    ...source,
    id: suggestStrategyScriptId(`${source.name} copy`, storage),
    name: `${source.name} · bản sao`,
    description: source.description,
    conditions: source.conditions.map((condition) => ({ ...condition })),
  };
  return upsertSavedStrategyScript(clone, undefined, storage);
}

export function importSavedStrategyScript(
  raw: string,
  storage?: StorageLike,
): StrategyScriptLibraryWriteResult {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, issues: ["SCRIPT_OBJECT_REQUIRED"] };
    }
    return upsertSavedStrategyScript(parsed as StrategyScript, undefined, storage);
  } catch {
    return { ok: false, issues: ["INVALID_JSON"] };
  }
}

export function deleteSavedStrategyScript(id: string, storage?: StorageLike): boolean {
  const normalized = id.trim();
  const saved = loadSavedStrategyScripts(storage);
  if (!saved.some((script) => script.id === normalized)) return false;
  saveStrategyScripts(saved.filter((script) => script.id !== normalized), storage);
  if (loadSelectedScannerStrategyId(storage) === normalized) saveSelectedScannerStrategyId(undefined, storage);
  return true;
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
