import { describe, expect, it } from "vitest";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS, sourceEnabled } from "@/contracts/analysis-source-settings";
import { ChartObjectRegistry } from "@/presentation/non-invasive-layer-bridge";
import { selectTabAnnotations } from "@/presentation/tab-overlay-policy";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
const level = { id: "l", zone: { low: 100, high: 100 }, members: [], independentSourceCount: 1, strengthScore: 1 };
const snapshot: FourTabAnalysisSnapshot = { snapshotId: "s", symbol: "BTC", primaryTimeframe: "1H", asOfCloseTime: 1, engineSnapshotIds: {}, directionStructure: { label: "x", direction: "BULLISH", reason: "x" }, priceMap: { checkpoint: level, targetX: level, invalidation: level }, participationLiquidity: { label: "x", reason: "x", partial: false }, decisionScenario: { state: "WATCH", direction: "BULLISH", confidence: "Thấp", targetX: level, invalidation: level } };
describe("source and presentation boundaries", () => { it("disables only the selected analysis source", () => { expect(sourceEnabled({ ...DEFAULT_ANALYSIS_SOURCE_SETTINGS, fib: false }, "AUTO_FIB")).toBe(false); expect(sourceEnabled({ ...DEFAULT_ANALYSIS_SOURCE_SETTINGS, fib: false }, "PIVOT")).toBe(true); }); it("text-only produces no tab annotations", () => expect(selectTabAnnotations("price", snapshot, { registry: new ChartObjectRegistry(), mobile: true, presentation: { mode: "TEXT_ONLY", temporaryReferenceWhenLayerHidden: true, dimUnrelatedAutomaticObjects: false, preserveUserPinnedObjects: true, preserveUserLockedObjects: true } })).toEqual([])); });

describe("registered source reuse", () => {
  it("emphasizes the original protected-engine object instead of drawing duplicate geometry", () => {
    const registry = new ChartObjectRegistry();
    registry.register({ objectId: "fib:1", sourceEngine: "AUTO_FIB", sourceSnapshotId: "fib-snapshot", rendererKind: "LEVEL", automatic: true, pinned: false, locked: false, visibleByLayer: true });
    const fibLevel = { ...level, id: "cluster:fib", members: [{ id: "fib:1", engineId: "AUTO_FIB", snapshotId: "fib-snapshot", zone: level.zone, strength: 1, independenceKey: "fib", label: "fib" }] };
    const annotations = selectTabAnnotations("price", { ...snapshot, priceMap: { checkpoint: fibLevel } }, { registry, mobile: false });
    expect(annotations).toHaveLength(1);
    expect(annotations[0].operation).toEqual({ type: "EMPHASIZE_EXISTING", objectId: "fib:1" });
  });
});

describe("plain chart annotations", () => {
  const priceSnapshot: FourTabAnalysisSnapshot = {
    ...snapshot,
    priceMap: {
      checkpoint: { ...level, id: "wait" },
      targetX: { ...level, id: "near" },
      targetY: { ...level, id: "next" },
      targetZ: { ...level, id: "far" },
      invalidation: { ...level, id: "stop" },
    },
  };

  it("keeps the normal price route focused and free of engine codes", () => {
    const annotations = selectTabAnnotations("price", priceSnapshot, { registry: new ChartObjectRegistry(), mobile: false, zoom: "NORMAL" });
    const labels = annotations.map((annotation) => annotation.label);
    expect(labels).toEqual(expect.arrayContaining(["Vùng chờ", "Mục tiêu gần", "Bỏ kịch bản"]));
    expect(labels).not.toEqual(expect.arrayContaining(["Mục tiêu tiếp", "Mục tiêu xa"]));
    expect(labels.join(" ")).not.toMatch(/\b(?:CK|X|Y|Z|POC|LQ)\b|Vô hiệu/);
  });

  it("reveals farther targets only at near semantic zoom", () => {
    const labels = selectTabAnnotations("price", priceSnapshot, { registry: new ChartObjectRegistry(), mobile: false, zoom: "NEAR" }).map((annotation) => annotation.label);
    expect(labels).toEqual(expect.arrayContaining(["Vùng chờ", "Mục tiêu gần", "Mục tiêu tiếp", "Mục tiêu xa", "Bỏ kịch bản"]));
  });
});
