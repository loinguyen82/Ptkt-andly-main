import { automatedAnalysisDistance } from "@/analysis-settings/automated-analysis-type";
import type { AnalysisType, AutoFibProfileIdentity, StructuralProfile } from "./types";

export const DEFAULT_FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

export function defaultStructuralProfile(analysisType: AnalysisType, timeframe?: string): StructuralProfile {
  return {
    method: "distance-separated-extremes",
    candleDistance: automatedAnalysisDistance(analysisType, timeframe),
    hierarchyLevel: analysisType === "enhanced" ? 1 : analysisType === "standard" ? 2 : 3,
    equalExtremePolicy: "keep-latest",
  };
}

export function defaultProfile(analysisType: AnalysisType = "standard"): AutoFibProfileIdentity {
  return { analysisType, profileVersion: `spidertrend-${analysisType}-2026-08-v2` };
}
