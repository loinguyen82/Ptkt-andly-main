import { fingerprint } from "@/core/fingerprint";
import { scoreFibConfluence } from "./scoring";
import type { AutoFibSnapshot } from "@/auto-fib";
import type { ConfluenceSourceLevel, FibConfluenceEngine } from "./types";

/**
 * Production Fib confluence policy:
 * - Daily Pivot is an independent reference family.
 * - Ichimoku must come from the Fib snapshot's own timeframe when timeframe
 *   metadata is available.
 * - Fib may reinforce Fib only from a different timeframe.
 *
 * Trendlines, channels, market targets and similar downstream/derived levels
 * remain useful elsewhere in Four Tab analysis, but cannot qualify a Fib level
 * and create circular evidence.
 */
export function strictFibConfluenceSources(
  snapshot: Pick<AutoFibSnapshot, "timeframe">,
  sources: readonly ConfluenceSourceLevel[],
): ConfluenceSourceLevel[] {
  return sources.filter((source) => {
    if (source.source === "pivot") return true;
    if (source.source === "ichimoku") {
      return source.timeframe === undefined || source.timeframe === snapshot.timeframe;
    }
    if (source.source === "other-timeframe-fib") {
      return source.timeframe !== undefined && source.timeframe !== snapshot.timeframe;
    }
    return false;
  });
}

export const fibConfluenceEngine: FibConfluenceEngine = {
  evaluate(snapshot, sources, config, tickSize, atr) {
    const policySources = strictFibConfluenceSources(snapshot, sources);
    const resultByRatio = Object.fromEntries(snapshot.levels.map((level) => [
      String(level.ratio),
      scoreFibConfluence(level.rawPrice, policySources, config, tickSize, atr),
    ]));
    const evaluationFingerprint = fingerprint({
      anchorSnapshotId: snapshot.snapshotId,
      sources: [...policySources].sort((a, b) => a.source.localeCompare(b.source)
        || a.price - b.price
        || (a.referenceId ?? "").localeCompare(b.referenceId ?? "")),
      config,
      tickSize,
      atr: atr ?? null,
    });
    return {
      evaluationId: `${snapshot.snapshotId}:${snapshot.sourceBarCutoffIndex}:${evaluationFingerprint}`,
      anchorSnapshotId: snapshot.snapshotId,
      evaluatedAt: snapshot.calculatedAt,
      sourceBarCutoffIndex: snapshot.sourceBarCutoffIndex,
      resultByRatio,
      visibleRatios: snapshot.levels
        .filter((level) => resultByRatio[String(level.ratio)].qualified)
        .map((level) => level.ratio),
    };
  },
};
