import { validateFourTabSnapshot } from "../integration/four-tab-snapshot-v2";
import { adaptFourTabSnapshot } from "./integration-adapter";
import { normalizeSidekickReactionLevels } from "./reaction-levels";
import type { SidekickSnapshotBundle } from "./types";

export function trustedSidekickBundle(
  value: unknown,
  snapshotId: string,
  currentPrice?: number,
): SidekickSnapshotBundle | null {
  if (!value || typeof value !== "object") return null;
  const bundle = value as Record<string, unknown>;
  const snapshot = bundle.snapshot;
  const reactionLevels = normalizeSidekickReactionLevels(bundle.reactionLevels, currentPrice);
  if (!snapshot || typeof snapshot !== "object"
    || (snapshot as Record<string, unknown>).snapshotId !== snapshotId
    || !Array.isArray(bundle.candidates)
    || bundle.candidates.length > 100
    || reactionLevels === null
    || typeof bundle.calibrationFingerprint !== "string"
    || bundle.calibrationFingerprint.length > 500) return null;

  try {
    validateFourTabSnapshot(snapshot as SidekickSnapshotBundle["snapshot"]);
    return {
      snapshot: snapshot as SidekickSnapshotBundle["snapshot"],
      candidates: adaptFourTabSnapshot(snapshot as SidekickSnapshotBundle["snapshot"], currentPrice),
      reactionLevels,
      calibrationFingerprint: `uncalibrated:${snapshotId}`,
    };
  } catch {
    return null;
  }
}
