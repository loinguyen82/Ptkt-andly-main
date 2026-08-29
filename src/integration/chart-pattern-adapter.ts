import type { EngineSnapshot } from "@/core/types";
import type { ChartPatternSnapshot } from "@/engines/chart-patterns";
import type { AdapterResult, ChartObjectReference } from "./existing-engine-adapters";

/**
 * Chart patterns are observational in V1: they may render and carry snapshot
 * provenance, but they do not add route levels/evidence until their scoring is
 * validated independently. This keeps existing decision semantics unchanged.
 */
export function adaptChartPatterns(
  snapshot: EngineSnapshot<ChartPatternSnapshot> | null | undefined,
): AdapterResult {
  if (!snapshot?.payload?.patterns.length) return { levels: [], evidence: [], objects: [] };

  const objects: ChartObjectReference[] = snapshot.payload.patterns.flatMap((pattern) => {
    const boundaries: ChartObjectReference[] = [
      {
        objectId: `${pattern.id}:upper`,
        sourceEngine: snapshot.engineId,
        sourceSnapshotId: snapshot.snapshotId,
        rendererKind: "LINE",
      },
      {
        objectId: `${pattern.id}:lower`,
        sourceEngine: snapshot.engineId,
        sourceSnapshotId: snapshot.snapshotId,
        rendererKind: "LINE",
      },
    ];
    if (pattern.state === "IN_FORCE") return boundaries;
    return [
      ...boundaries,
      {
        objectId: `${pattern.id}:${pattern.state.toLowerCase()}`,
        sourceEngine: snapshot.engineId,
        sourceSnapshotId: snapshot.snapshotId,
        rendererKind: "EVENT",
      },
    ];
  });

  return { levels: [], evidence: [], objects };
}
