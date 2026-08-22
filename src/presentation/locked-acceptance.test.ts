import { describe, expect, it } from "vitest";
import { ChartObjectRegistry, DEFAULT_OVERLAY_POLICY, materializeOverlay } from "./non-invasive-layer-bridge";
import { DESKTOP_BUDGET, MOBILE_BUDGET, selectAnnotations } from "./annotation-materializer";
import { resolveLabelCollision } from "./label-collision";
import { VisualHysteresis } from "./visual-hysteresis";

const candidate = (id: string, kind: "TRENDLINE" | "SCENARIO_GUIDE" = "TRENDLINE") => ({ id, kind, priority: 10, label: id, operation: { type: "DRAW_DERIVED_OVERLAY" as const, objectId: id, label: id } });

describe("locked presentation acceptance criteria", () => {
  it("AC-14/17: hidden layer stays hidden and emits temporary non-persistent reference", () => { const registry = new ChartObjectRegistry(); registry.register({ objectId: "pivot:1", sourceEngine: "PIVOT", sourceSnapshotId: "s", rendererKind: "LEVEL", automatic: true, pinned: false, locked: false, visibleByLayer: false }); expect(materializeOverlay(registry, "pivot:1", "CK")).toEqual([{ type: "DRAW_TEMP_REFERENCE", objectId: "pivot:1", label: "CK" }]); expect(registry.get("pivot:1")?.visibleByLayer).toBe(false); });
  it("AC-14/17: hidden known objects stay absent when temporary references are disabled", () => { const registry = new ChartObjectRegistry(); registry.register({ objectId: "pivot:1", sourceEngine: "PIVOT", sourceSnapshotId: "s", rendererKind: "LEVEL", automatic: true, pinned: false, locked: false, visibleByLayer: false }); expect(materializeOverlay(registry, "pivot:1", "CK", { mode: "HIGHLIGHT", temporaryReferenceWhenLayerHidden: false, dimUnrelatedAutomaticObjects: false })).toEqual([]); });
  it("AC-16: visible source is emphasized without duplicate geometry", () => { const registry = new ChartObjectRegistry(); registry.register({ objectId: "fib:1", sourceEngine: "AUTO_FIB", sourceSnapshotId: "s", rendererKind: "LEVEL", automatic: true, pinned: false, locked: false, visibleByLayer: true }); expect(materializeOverlay(registry, "fib:1", "X")).toEqual([{ type: "EMPHASIZE_EXISTING", objectId: "fib:1" }]); });
  it("AC-19: default presentation is highlight", () => expect(DEFAULT_OVERLAY_POLICY.mode).toBe("HIGHLIGHT"));
  it("AC-21/22: trendline and scenario-guide budgets are capped", () => { expect(selectAnnotations(Array.from({ length: 5 }, (_, index) => candidate(`${index}`)), MOBILE_BUDGET)).toHaveLength(2); expect(selectAnnotations(Array.from({ length: 5 }, (_, index) => candidate(`${index}`)), DESKTOP_BUDGET)).toHaveLength(3); expect(selectAnnotations(Array.from({ length: 3 }, (_, index) => candidate(`${index}`, "SCENARIO_GUIDE")), DESKTOP_BUDGET)).toHaveLength(1); });
  it("AC-25: collisions discard labels before altering geometry", () => expect(resolveLabelCollision([{ id: "a", value: "a", priority: 2, rect: { left: 0, top: 0, width: 20, height: 10 } }, { id: "b", value: "b", priority: 1, rect: { left: 5, top: 0, width: 20, height: 10 } }]).map((item) => item.id)).toEqual(["a"]));
  it("AC-26: retains annotation through hysteresis hold bars", () => { const hysteresis = new VisualHysteresis(2); expect(hysteresis.retain("x", 10, 50)).toBe(true); expect(hysteresis.retain("x", 11, 1)).toBe(true); expect(hysteresis.retain("x", 12, 1)).toBe(false); });
  it("AC-26: stable annotations do not blink after the hold window", () => { const hysteresis = new VisualHysteresis(2); expect([10, 11, 12, 13].map((bar) => hysteresis.retain("x", bar, 50))).toEqual([true, true, true, true]); });
});
