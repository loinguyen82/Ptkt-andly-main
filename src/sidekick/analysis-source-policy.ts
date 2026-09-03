import type { ConfluenceSourceLevel } from "@/confluence";
import { sourceEnabled, type AnalysisSourceSettings } from "@/contracts/analysis-source-settings";
import type { SidekickReactionLevel } from "./types";
import type { SidekickWorkspaceContext } from "./workspace-context";

function confluenceSourceEnabled(source: ConfluenceSourceLevel["source"], settings: AnalysisSourceSettings): boolean {
  if (source === "pivot") return settings.pivot;
  if (source === "ichimoku") return settings.ichimoku;
  if (source === "trendline") return settings.trendline;
  if (source === "other-timeframe-fib") return settings.fib;
  return true;
}

export function filterSidekickConfluenceSourcesByAnalysisSources(
  sources: readonly ConfluenceSourceLevel[],
  settings: AnalysisSourceSettings,
): readonly ConfluenceSourceLevel[] {
  return sources.filter((source) => confluenceSourceEnabled(source.source, settings));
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
        const filtered = {
          ...baseEngine,
          ...(filteredSnapshots?.length ? { snapshots: filteredSnapshots } : {}),
          ...(settings.pivot && pivot ? { pivot } : {}),
          ...(settings.trendline && trendlines?.length ? { trendlines } : {}),
          ...(settings.fib && fibonacci ? { fibonacci } : {}),
          ...(settings.ichimoku && ichimokuEngine ? { ichimokuEngine } : {}),
          ...(settings.volume && volume ? { volume } : {}),
        };
        return Object.keys(filtered).length > 0 ? filtered : undefined;
      })()
    : undefined;

  return {
    ...context,
    ...(indicators ? { indicators } : { indicators: undefined }),
    ...(engine ? { engine } : { engine: undefined }),
  };
}
