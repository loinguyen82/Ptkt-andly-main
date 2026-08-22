import { normalizeAnalysisTab, type CompactAnalysisTabId } from "@/components/analysis-tab-model";

const ANALYSIS_TAB_KEY = "spidertrend-analysis-tab";
const CHART_MODE_KEY = "spidertrend-chart-mode-v1";

export type DashboardChartMode = "simple" | "full";

function read(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {
    // Preferences remain usable in memory when browser storage is unavailable.
  }
}

export function loadDashboardAnalysisTab(): CompactAnalysisTabId {
  return normalizeAnalysisTab(read(ANALYSIS_TAB_KEY));
}

export function saveDashboardAnalysisTab(tab: CompactAnalysisTabId): void {
  write(ANALYSIS_TAB_KEY, tab);
}

export function loadDashboardChartMode(): DashboardChartMode {
  return read(CHART_MODE_KEY) === "full" ? "full" : "simple";
}

export function saveDashboardChartMode(mode: DashboardChartMode): void {
  write(CHART_MODE_KEY, mode);
}
