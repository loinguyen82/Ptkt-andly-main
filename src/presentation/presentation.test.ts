import { describe, expect, it } from "vitest";
import { MOBILE_BUDGET, selectAnnotations } from "@/presentation/annotation-materializer";
import { resolveLabelCollision } from "@/presentation/label-collision";

describe("minimal presentation", () => {
  it("enforces mobile annotation budget", () => { const entries = Array.from({ length: 12 }, (_, index) => ({ id: `${index}`, kind: "LEVEL" as const, priority: index, label: "X", operation: { type: "DRAW_DERIVED_OVERLAY" as const, objectId: `${index}`, label: "X" } })); expect(selectAnnotations(entries, MOBILE_BUDGET)).toHaveLength(5); });
  it("hides colliding labels before geometry", () => expect(resolveLabelCollision([{ id: "a", value: "a", priority: 2, rect: { left: 0, top: 0, width: 20, height: 10 } }, { id: "b", value: "b", priority: 1, rect: { left: 5, top: 0, width: 20, height: 10 } }]).map((item) => item.id)).toEqual(["a"]));
});
