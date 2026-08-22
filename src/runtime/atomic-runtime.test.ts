import { describe, expect, it } from "vitest";
import { AtomicSnapshotStore } from "@/runtime/atomic-snapshot-store";
import { EngineRefreshRouter } from "@/runtime/engine-refresh-router";

describe("atomic runtime", () => {
  it("rejects stale generations", () => {
    const store = new AtomicSnapshotStore<number>(); const first = store.begin(); const second = store.begin();
    expect(store.publish(first, 1)).toBe(false); expect(store.publish(second, 2)).toBe(true); expect(store.current()).toBe(2);
  });
  it("routes viewport without recompute", () => expect(new EngineRefreshRouter().dispatch({ type: "VIEWPORT_CHANGED" })).toEqual({ recomputeCoreEngines: [], rebuildFourTabIntegration: false, rebuildChartPresentation: true }));
});
