import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

let currentSnapshot: FourTabAnalysisSnapshot | null = null;
const listeners = new Set<() => void>();

export function publishFourTabRuntimeSnapshot(snapshot: FourTabAnalysisSnapshot): void {
  if (currentSnapshot === snapshot) return;
  currentSnapshot = snapshot;
  for (const listener of listeners) listener();
}

export function currentFourTabRuntimeSnapshot(): FourTabAnalysisSnapshot | null {
  return currentSnapshot;
}

export function subscribeFourTabRuntimeSnapshot(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test/support helper. Production callers should let the last valid snapshot remain available. */
export function clearFourTabRuntimeSnapshot(): void {
  if (currentSnapshot === null) return;
  currentSnapshot = null;
  for (const listener of listeners) listener();
}
