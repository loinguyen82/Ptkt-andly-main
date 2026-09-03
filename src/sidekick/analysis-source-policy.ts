import { sourceEnabled, type AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import type { SidekickReactionLevel } from "./types";
import type { SidekickWorkspaceContext } from "./workspace-context";

function confluenceFamilyEnabled(family: string, settings: AnalysisSourceSettings): boolean {
  if (family === "PIVOT") return settings.pivot;
  if (family === "ICHIMOKU") return settings.ichimoku;
  if (family === "TRENDLINE") return settings.trendline;
  if (family === "OTHER_TIMEFRAME_FIB") return settings.fib;
  return true;
}

function filterFibonacci(
  fibonacci: NonNullable<NonNullable<SidekickWorkspaceContext["engine"]>["fibonacci"]> | undefined,
  settings: AnalysisSourceSettings,
) {
  if (!settings.fib || !fibonacci) return undefined;
  if (!fibonacci.levels?.length) return fibonacci;

  return {
    ...fibonacci,
    levels: fibonacci.levels.map((level) => {
      if (!level.sourceFamilies?.length) return level;
      const sourceFamilies = level.sourceFamilies.filter((family) => confluenceFamilyEnabled(family, settings));
      if (sourceFamilies.length === level.sourceFamilies.length) return level;

      // The old score/qualification was computed with evidence the user has
      // now disabled. Do not expose a number we can no longer substantiate.
      const { confluenceScore: _confluenceScore, qualified: _qualified, sourceFamilies: _sourceFamilies, ...baseLevel } = level;
      return {
        ...baseLevel,
        ...(sourceFamilies.length ? { sourceFamilies } : {}),
      };
    }),
  };
}

export function filterSidekickReactionLevelsByAnalysisSources(
  levels: readonly SidekickReactionLevel[],
  settings: AnalysisSourceSettings,
): readonly SidekickReactionLevel[] {
  return settings.trendline ? levels : levels.filter((level) => level.sourceKind !== "TRENDLINE");
}

export function filterSidekickWorkspaceByAnalysisSources(
  context: SidekickWorkspaceContext,
  settings: AnalysisSourceSettings,
): SidekickWorkspaceContext {
  const { indicators: _indicators, engine: _engine, ...baseContext } = context;
  const indicators = context.indicators
    ? (() => {
        const { ichimoku, ...baseIndicators } = context.indicators;
        const filtered = {
          ...baseIndicators,
          ...(settings.ichimoku && ichimoku ? { ichimoku } : {}),
        };
        return Object.keys(filtered).length > 0 ? filtered : undefined;
      })()
    : undefined;

  const engine = context.engine
    ? (() => {
        const {
          snapshots,
          pivot,
          trendlines,
          fibonacci,
          ichimokuEngine,
          volume,
          ...baseEngine
        } = context.engine;
        const filteredSnapshots = snapshots?.filter((snapshot) => sourceEnabled(settings, snapshot.engineId));
        const filteredFibonacci = filterFibonacci(fibonacci, settings);
        const filtered = {
          ...baseEngine,
          ...(filteredSnapshots?.length ? { snapshots: filteredSnapshots } : {}),
          ...(settings.pivot && pivot ? { pivot } : {}),
          ...(settings.trendline && trendlines?.length ? { trendlines } : {}),
          ...(filteredFibonacci ? { fibonacci: filteredFibonacci } : {}),
          ...(settings.ichimoku && ichimokuEngine ? { ichimokuEngine } : {}),
          ...(settings.volume && volume ? { volume } : {}),
        };
        return Object.keys(filtered).length > 0 ? filtered : undefined;
      })()
    : undefined;

  return {
    ...baseContext,
    ...(indicators ? { indicators } : {}),
    ...(engine ? { engine } : {}),
  };
}
