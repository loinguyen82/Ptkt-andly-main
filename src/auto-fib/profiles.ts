import type { AnalysisType, AutoFibProfileIdentity, StructuralProfile } from "./types";

export const DEFAULT_FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

const DISTANCES: Record<AnalysisType, number> = { enhanced: 3, standard: 6, original: 12 };

const TIMEFRAME_DISTANCES: Partial<Record<string, Record<AnalysisType, number>>> = {
  "1H": { enhanced: 5, standard: 8, original: 13 },
};

export function defaultStructuralProfile(analysisType: AnalysisType, timeframe?: string): StructuralProfile {
  return { method: "distance-separated-extremes", candleDistance: TIMEFRAME_DISTANCES[timeframe ?? ""]?.[analysisType] ?? DISTANCES[analysisType], hierarchyLevel: analysisType === "enhanced" ? 1 : analysisType === "standard" ? 2 : 3, equalExtremePolicy: "keep-latest" };
}

export function defaultProfile(analysisType: AnalysisType = "standard"): AutoFibProfileIdentity {
  return { analysisType, profileVersion: `spidertrend-${analysisType}-2026-08-v2` };
}
