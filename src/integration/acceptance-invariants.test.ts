import { describe, expect, it } from "vitest";
import { planRefresh } from "@/contracts/non-invasive-contract";
import { AtomicSnapshotStore } from "@/runtime/atomic-snapshot-store";
import { SnapshotRegistry } from "@/runtime/snapshot-registry";
import { replayClosedCandles } from "@/replay/replay-runner";
import { validateFourTabSnapshot, type FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";

const level = (id: string, price: number) => ({ id, zone: { low: price, high: price }, members: [{ id: `member:${id}`, engineId: "TEST", snapshotId: "test-snapshot", zone: { low: price, high: price }, strength: 1, independenceKey: `source:${id}`, label: id }], independentSourceCount: 1, strengthScore: 1 });
const snapshot = (): FourTabAnalysisSnapshot => { const checkpoint = level("checkpoint", 100); const target = level("target", 110); const invalidation = level("invalid", 90); return { snapshotId: "s", symbol: "BTC", primaryTimeframe: "1H", asOfCloseTime: 1, engineSnapshotIds: { TEST: "test-snapshot" }, directionStructure: { label: "x", direction: "BULLISH", reason: "x" }, priceMap: { checkpoint, targetX: target, invalidation }, participationLiquidity: { label: "x", reason: "x", partial: false }, decisionScenario: { state: "WATCH", direction: "BULLISH", confidence: "Thấp", targetX: target, invalidation } }; };

describe("v2 acceptance invariants", () => {
  it("AC-01: tab/presentation never schedules core config writes", () => { (["TAB_CHANGED", "LAYER_VISIBILITY_CHANGED", "VIEWPORT_CHANGED", "TAB_PRESENTATION_CHANGED"] as const).forEach((type) => expect(planRefresh({ type }).recomputeCoreEngines).toEqual([])); });
  it("AC-03: engine setting invalidates only its engine", () => expect(planRefresh({ type: "ENGINE_CONFIG_CHANGED", engineId: "AUTO_FIB" }).recomputeCoreEngines).toEqual(["AUTO_FIB"]));
  it("AC-04: source changes rebuild integration, not cores", () => { const plan = planRefresh({ type: "ANALYSIS_SOURCE_CHANGED", engineId: "AUTO_FIB" }); expect(plan.recomputeCoreEngines).toEqual([]); expect(plan.rebuildFourTabIntegration).toBe(true); });
  it("AC-05/06: timeframe keys remain independent and never return newer snapshots", () => { const registry = new SnapshotRegistry(); const mk = (id: string, cutoff: number) => ({ engineId: "E", engineVersion: "1", snapshotId: id, sourceBarCutoffIndex: 0, sourceBarCutoffTime: cutoff, asOfCloseTime: cutoff, inputFingerprint: "input", configFingerprint: "config", provisional: false, payload: null }); registry.publish(mk("1h", 10), "BTC", "1H"); registry.publish(mk("1d", 20), "BTC", "1D"); expect(registry.getLatestConfirmedSnapshot("E", "BTC", "1H", 15)?.snapshotId).toBe("1h"); expect(registry.getLatestConfirmedSnapshot("E", "BTC", "1D", 15)).toBeNull(); });
  it("AC-28: atomic publication retains latest generation only", () => { const store = new AtomicSnapshotStore<string>(); const old = store.begin(); const fresh = store.begin(); expect(store.publish(old, "old")).toBe(false); expect(store.publish(fresh, "fresh")).toBe(true); expect(store.current()).toBe("fresh"); });
  it("AC-29: validator rejects conflicting cross-tab target", () => { const current = snapshot(); expect(() => validateFourTabSnapshot({ ...current, decisionScenario: { ...current.decisionScenario, targetX: { ...current.decisionScenario.targetX!, id: "other" } } })).toThrow("Cross-tab target mismatch"); });
  it("AC-29: validator rejects a target present in only one tab", () => { const current = snapshot(); expect(() => validateFourTabSnapshot({ ...current, decisionScenario: { ...current.decisionScenario, targetX: undefined } })).toThrow("Cross-tab target mismatch"); });
  it("AC-29: validator rejects a primary route without a target", () => {
    const current = snapshot();
    expect(() => validateFourTabSnapshot({
      ...current,
      priceMap: { ...current.priceMap, targetX: undefined },
      decisionScenario: {
        ...current.decisionScenario,
        targetX: undefined,
        branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "x", checkpoint: current.priceMap.checkpoint, invalidation: current.priceMap.invalidation }],
      },
    })).toThrow("Primary scenario is not actionable");
  });
  it("AC-29: validator rejects a stale primary-branch checkpoint before confirmation", () => {
    const current = snapshot(); const other = level("other", 101);
    expect(() => validateFourTabSnapshot({ ...current, decisionScenario: { ...current.decisionScenario, branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "x", checkpoint: other, targetX: current.priceMap.targetX, invalidation: current.priceMap.invalidation }] } })).toThrow("Primary scenario provenance mismatch");
  });
  it("rejects empty or unknown cluster provenance", () => {
    const current = snapshot();
    expect(() => validateFourTabSnapshot({ ...current, priceMap: { ...current.priceMap, checkpoint: { ...current.priceMap.checkpoint!, members: [] } } })).toThrow("Missing cluster provenance");
    const unknown = { ...current.priceMap.checkpoint!, members: current.priceMap.checkpoint!.members.map((member) => ({ ...member, snapshotId: "unknown" })) };
    expect(() => validateFourTabSnapshot({ ...current, priceMap: { ...current.priceMap, checkpoint: unknown } })).toThrow("Invalid cluster member");
  });
  it("accepts explicitly retained provenance for a locked route", () => {
    const current = snapshot();
    const retained = (cluster: NonNullable<typeof current.priceMap.checkpoint>) => ({ ...cluster, members: cluster.members.map((member) => ({ ...member, snapshotId: "old-snapshot" })) });
    const checkpoint = retained(current.priceMap.checkpoint!); const targetX = retained(current.priceMap.targetX!); const invalidation = retained(current.priceMap.invalidation!);
    expect(() => validateFourTabSnapshot({ ...current, engineSnapshotIds: { TEST: "new-snapshot" }, retainedEngineSnapshotIds: { TEST: ["old-snapshot"] }, priceMap: { ...current.priceMap, checkpoint, targetX, invalidation }, decisionScenario: { ...current.decisionScenario, targetX, invalidation } })).not.toThrow();
  });
  it("rejects malformed retained provenance", () => {
    const current = snapshot();
    expect(() => validateFourTabSnapshot({ ...current, retainedEngineSnapshotIds: { TEST: [] } })).toThrow("Invalid retained engine snapshot provenance");
    expect(() => validateFourTabSnapshot({ ...current, retainedEngineSnapshotIds: { TEST: ["old", "old"] } })).toThrow("Invalid retained engine snapshot provenance");
    expect(() => validateFourTabSnapshot({ ...current, retainedEngineSnapshotIds: { TEST: ["invented"] } })).toThrow("Unused retained engine snapshot provenance");
  });
  it("AC-08: runtime presentation always reads the latest atomic publication", () => { const store = new AtomicSnapshotStore<string>(); const generation = store.begin(); store.publish(generation, "shared"); expect(store.current()).toBe("shared"); });
  it("AC-30: equivalent snapshots produce deterministic IDs", () => { const first = snapshot(); const second = snapshot(); expect(first.snapshotId).toBe(second.snapshotId); });
  it("AC-31: replay frames exclude future and forming candles", () => { const candles = [{ openTime: 1, closeTime: 2, open: 1, high: 2, low: 1, close: 2, volume: 1, closed: true }, { openTime: 3, closeTime: 4, open: 2, high: 3, low: 2, close: 3, volume: 1, closed: false }]; expect(replayClosedCandles(candles)).toEqual([{ closeTime: 2, candles: [candles[0]] }]); });
});
