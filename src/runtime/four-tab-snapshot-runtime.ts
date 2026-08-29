import { validateFourTabSnapshot, type FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import type { AnalysisTabId } from "@/presentation/tab-overlay-policy";
import { selectTabAnnotations, type TabOverlayContext } from "@/presentation/tab-overlay-policy";
import { AtomicSnapshotStore } from "./atomic-snapshot-store";
import { publishFourTabRuntimeSnapshot } from "./four-tab-snapshot-bus";

export class FourTabSnapshotRuntime {
  private readonly store = new AtomicSnapshotStore<FourTabAnalysisSnapshot>();
  private failure: Error | null = null;

  analyze(build: () => FourTabAnalysisSnapshot): FourTabAnalysisSnapshot | null {
    const generation = this.store.begin();
    try {
      const candidate = build();
      validateFourTabSnapshot(candidate);
      if (!this.store.publish(generation, candidate)) return this.store.current();
      publishFourTabRuntimeSnapshot(candidate);
      this.failure = null;
      return candidate;
    } catch (error) {
      if (generation === this.store.currentGeneration()) this.failure = error instanceof Error ? error : new Error("Snapshot analysis failed");
      return this.store.current();
    }
  }

  async analyzeAsync(build: () => Promise<FourTabAnalysisSnapshot>): Promise<FourTabAnalysisSnapshot | null> {
    const generation = this.store.begin();
    try {
      const candidate = await build();
      validateFourTabSnapshot(candidate);
      if (!this.store.publish(generation, candidate)) return this.store.current();
      publishFourTabRuntimeSnapshot(candidate);
      this.failure = null;
      return candidate;
    } catch (error) {
      if (generation === this.store.currentGeneration()) this.failure = error instanceof Error ? error : new Error("Snapshot analysis failed");
      return this.store.current();
    }
  }

  current(): FourTabAnalysisSnapshot | null { return this.store.current(); }
  lastError(): Error | null { return this.failure; }
  presentation(tab: AnalysisTabId, context: TabOverlayContext) { const snapshot = this.store.current(); return snapshot ? selectTabAnnotations(tab, snapshot, context) : []; }
}
