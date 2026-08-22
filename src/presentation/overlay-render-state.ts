import type { RegisteredChartObject } from "./non-invasive-layer-bridge";
export type TemporaryRenderState = "DEFAULT" | "EMPHASIZED" | "DIMMED";
export class OverlayRenderState {
  private readonly states = new Map<string, TemporaryRenderState>();
  applyEmphasis(objectId: string): void { this.states.set(objectId, "EMPHASIZED"); }
  applyMinimal(objects: readonly RegisteredChartObject[], relatedIds: ReadonlySet<string>): void { for (const object of objects) if (object.automatic && !object.pinned && !object.locked && !relatedIds.has(object.objectId)) this.states.set(object.objectId, "DIMMED"); }
  get(objectId: string): TemporaryRenderState { return this.states.get(objectId) ?? "DEFAULT"; }
  reset(): void { this.states.clear(); }
}
