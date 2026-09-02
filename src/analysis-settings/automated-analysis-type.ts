export type AutomatedAnalysisType = "original" | "standard" | "enhanced";

const DEFAULT_DISTANCE: Readonly<Record<AutomatedAnalysisType, number>> = {
  enhanced: 3,
  standard: 6,
  original: 12,
};

const TIMEFRAME_DISTANCE: Readonly<Partial<Record<string, Readonly<Record<AutomatedAnalysisType, number>>>>> = {
  "1H": { enhanced: 5, standard: 8, original: 13 },
};

/**
 * PTKT's explicit sensitivity profile for the shared automated Analysis Type.
 *
 * TrendSpider documents the public ordering (Enhanced = most sensitive,
 * Original = least sensitive) and that the Trends Analysis Type also adjusts
 * Auto Fibs, but it does not publish the current per-resolution factory
 * numbers. These are PTKT's existing Auto Fib distances, now shared so Auto
 * Fib and Auto Trendline cannot silently drift when one Analysis Type changes.
 */
export function automatedAnalysisDistance(
  analysisType: AutomatedAnalysisType,
  timeframe?: string,
): number {
  return TIMEFRAME_DISTANCE[timeframe ?? ""]?.[analysisType] ?? DEFAULT_DISTANCE[analysisType];
}
