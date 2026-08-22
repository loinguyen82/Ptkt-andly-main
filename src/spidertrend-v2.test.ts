import { describe, expect, it } from "vitest";
import { buildSnapshot, fingerprint } from "@/core/fingerprint";
import { confirmedCandles, type Candle } from "@/core/types";
import { planRefresh } from "@/contracts/non-invasive-contract";
import { clusterLevels } from "@/integration/four-tab-snapshot-v2";
import { ChartObjectRegistry, materializeOverlay } from "@/presentation/non-invasive-layer-bridge";

const candles: Candle[] = [
  { openTime: 1, closeTime: 2, open: 10, high: 12, low: 9, close: 11, volume: 5, closed: true },
  { openTime: 3, closeTime: 4, open: 11, high: 13, low: 10, close: 12, volume: 6, closed: false },
];

describe("Spidertrend v2 invariants", () => {
  it("excludes forming candles from official input", () => expect(confirmedCandles(candles, 4)).toEqual([candles[0]]));
  it("fingerprints are deterministic and revision-sensitive", () => {
    expect(fingerprint({ x: 1 })).toBe(fingerprint({ x: 1 }));
    expect(fingerprint({ a: 1, b: { c: 2, d: 3 } })).toBe(fingerprint({ b: { d: 3, c: 2 }, a: 1 }));
    expect(buildSnapshot({ engineId: "X", engineVersion: "1", candles, asOfCloseTime: 2, config: {}, payload: 1 }).snapshotId).not.toBe(buildSnapshot({ engineId: "X", engineVersion: "1", candles: [{ ...candles[0], close: 11.1 }], asOfCloseTime: 2, config: {}, payload: 1 }).snapshotId);
  });
  it("presentation actions never recompute core", () => expect(planRefresh({ type: "TAB_CHANGED" }).recomputeCoreEngines).toEqual([]));
  it("clusters nearby levels without fixed source duplication", () => {
    const clusters = clusterLevels([{ id: "a", engineId: "A", snapshotId: "1", zone: { low: 100, high: 100 }, strength: 0.5, independenceKey: "one", label: "A" }, { id: "b", engineId: "B", snapshotId: "1", zone: { low: 100.4, high: 100.4 }, strength: 0.6, independenceKey: "two", label: "B" }], 1);
    expect(clusters).toHaveLength(1); expect(clusters[0].independentSourceCount).toBe(2);
  });
  it("uses existing visible geometry before transient overlays", () => {
    const registry = new ChartObjectRegistry(); registry.register({ objectId: "trendline:1", sourceEngine: "AUTO_TRENDLINE", sourceSnapshotId: "s", rendererKind: "LINE", automatic: true, pinned: false, locked: false, visibleByLayer: true });
    expect(materializeOverlay(registry, "trendline:1", "TL↑")).toEqual([{ type: "EMPHASIZE_EXISTING", objectId: "trendline:1" }]);
  });
  it("text-only creates no chart operation", () => expect(materializeOverlay(new ChartObjectRegistry(), "derived:1", "X", { mode: "TEXT_ONLY", temporaryReferenceWhenLayerHidden: true, dimUnrelatedAutomaticObjects: false })).toEqual([]));
});
