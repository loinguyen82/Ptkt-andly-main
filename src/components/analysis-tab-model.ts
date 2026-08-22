/**
 * The four views are deliberately kept as a UI-only selection.  They all read
 * the same atomic four-tab snapshot; changing a view must never mutate an
 * engine or its chart-layer settings.
 */
export type CompactAnalysisTabId = "trend" | "price" | "flow" | "scenario";

const analysisTabs: readonly CompactAnalysisTabId[] = ["trend", "price", "flow", "scenario"];

export function isAnalysisTab(value: string | null): value is CompactAnalysisTabId {
  return value !== null && analysisTabs.includes(value as CompactAnalysisTabId);
}

export function normalizeAnalysisTab(value: string | null): CompactAnalysisTabId {
  return isAnalysisTab(value) ? value : "scenario";
}
