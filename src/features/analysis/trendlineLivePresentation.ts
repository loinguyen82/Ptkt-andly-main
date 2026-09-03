import {
  toRenderable,
  type EngineOutput,
  type RenderableTrendline,
  type TrendlinePresentationCursor,
} from "@/spidertrend-auto-trendline";
import type { TrendlineUiSettings } from "@/trendlineSettings";
import { selectTrendlineTradeEntries, type TrendlineTradeEntry } from "./trendlineTradeEntries";
import { selectTrendlineViewLines } from "./trendlineView";

export interface TrendlineLiveProjection {
  /**
   * Identity of the already-materialized trendline view. Live price is
   * intentionally excluded so ticks can update presentation in-place.
   */
  presentationKey: string;
  lines: readonly RenderableTrendline[];
  entries: readonly TrendlineTradeEntry[];
  entryKey: string;
}

export function trendlinePresentationKey(
  output: EngineOutput | undefined,
  settings: TrendlineUiSettings,
  cursor: TrendlinePresentationCursor,
): string {
  return [
    output?.snapshotId ?? "NO_TRENDLINE_SNAPSHOT",
    output?.symbol ?? "",
    output?.timeframe ?? "",
    settings.analysisType,
    settings.drawingInput,
    settings.qualityMode,
    settings.minimumScore,
    settings.primaryLineCount,
    settings.supplementalLines ? 1 : 0,
    settings.nearTouchAtrFactor,
    settings.pulseEnabled ? 1 : 0,
    cursor.currentIndex,
    cursor.currentTime,
  ].join("|");
}

export function trendlineEntryKey(entries: readonly TrendlineTradeEntry[]): string {
  return entries
    .map((entry) => `${entry.type}:${entry.price}:${entry.score}`)
    .join("|");
}

/**
 * Reprojects only the live presentation state from an immutable closed-candle
 * engine output. No engine geometry, ranking, or snapshot identity is changed.
 */
export function buildTrendlineLiveProjection(
  output: EngineOutput | undefined,
  settings: TrendlineUiSettings,
  cursor: TrendlinePresentationCursor,
  currentPrice: number | undefined,
): TrendlineLiveProjection {
  const selected = selectTrendlineViewLines(output, settings);
  const lines = toRenderable(
    selected,
    cursor.currentIndex,
    cursor.currentTime,
    settings.qualityMode,
    currentPrice,
    settings.nearTouchAtrFactor,
  );
  const entries = selectTrendlineTradeEntries(
    selected,
    cursor.currentIndex,
    currentPrice,
    settings.minimumScore,
  );

  return {
    presentationKey: trendlinePresentationKey(output, settings, cursor),
    lines,
    entries,
    entryKey: trendlineEntryKey(entries),
  };
}
