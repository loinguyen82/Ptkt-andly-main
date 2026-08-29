import type { EngineId } from "@/contracts/non-invasive-contract";

export interface AnalysisSourceSettings { trendline: boolean; fib: boolean; pivot: boolean; ichimoku: boolean; volume: boolean; }
export const DEFAULT_ANALYSIS_SOURCE_SETTINGS: AnalysisSourceSettings = { trendline: true, fib: true, pivot: true, ichimoku: true, volume: true };
export function sourceEnabled(settings: AnalysisSourceSettings, engineId: EngineId): boolean {
  if (engineId === "AUTO_TRENDLINE") return settings.trendline;
  if (engineId === "AUTO_FIB") return settings.fib;
  if (engineId === "PIVOT") return settings.pivot;
  if (engineId === "ICHIMOKU") return settings.ichimoku;
  if (engineId === "VOLUME_PROFILE" || engineId === "ANCHORED_VOLUME_PROFILE" || engineId === "VWAP" || engineId === "ANCHORED_VWAP" || engineId === "PARTICIPATION") return settings.volume;
  return true;
}