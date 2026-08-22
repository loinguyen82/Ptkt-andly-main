import { describe, expect, it } from "vitest";
import { collisionFilteredLabels } from "./annotation-label-layout";
import type { AnnotationCandidate } from "./annotation-materializer";
const candidate = (id: string, priority: number): AnnotationCandidate => ({ id, kind: "LEVEL", priority, label: id, operation: { type: "DRAW_DERIVED_OVERLAY", objectId: id, label: id } });
describe("annotation label layout", () => {
  it("uses price-coordinate placement", () => {
    const [label] = collisionFilteredLabels([candidate("a", 1)], 400, () => 200);
    expect(label.labelPlacement).toEqual({ top: 193, side: "right" });
  });
  it("suppresses exact same-lane coordinate collisions by priority", () => {
    const labels = collisionFilteredLabels([candidate("low", 1), candidate("high", 2)], 100, () => 100);
    expect(labels.find((label) => label.id === "high")?.label).toBe("high");
    expect(labels.find((label) => label.id === "low")?.label).toBeUndefined();
  });
  it("keeps fallback placement when coordinate unavailable", () => {
    const [label] = collisionFilteredLabels([candidate("a", 1)], 400, () => null);
    expect(label.labelPlacement?.top).toBe(32);
  });
});
