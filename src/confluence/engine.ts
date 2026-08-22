import { fingerprint } from "@/core/fingerprint";
import { scoreFibConfluence } from "./scoring";
import type { FibConfluenceEngine } from "./types";

export const fibConfluenceEngine: FibConfluenceEngine = {
  evaluate(snapshot, sources, config, tickSize, atr) {
    const resultByRatio = Object.fromEntries(snapshot.levels.map((level) => [
      String(level.ratio),
      scoreFibConfluence(level.rawPrice, sources, config, tickSize, atr),
    ]));
    const evaluationFingerprint = fingerprint({
      anchorSnapshotId: snapshot.snapshotId,
      sources: [...sources].sort((a, b) => a.source.localeCompare(b.source)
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
