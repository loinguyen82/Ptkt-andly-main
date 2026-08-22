export type ChartObjectKind = "LINE" | "LEVEL" | "ZONE" | "EVENT" | "INDICATOR_COMPONENT";
export interface RegisteredChartObject { objectId: string; sourceEngine: string; sourceSnapshotId: string; rendererKind: ChartObjectKind; automatic: boolean; pinned: boolean; locked: boolean; visibleByLayer: boolean; }
export type OverlayOperation = { type: "EMPHASIZE_EXISTING"; objectId: string } | { type: "DRAW_TEMP_REFERENCE" | "DRAW_DERIVED_OVERLAY"; objectId: string; label: string } | { type: "DIM_AUTOMATIC_OBJECT"; objectId: string };
export interface OverlayPolicy { mode: "HIGHLIGHT" | "MINIMAL" | "TEXT_ONLY"; temporaryReferenceWhenLayerHidden: boolean; dimUnrelatedAutomaticObjects: boolean; }
export const DEFAULT_OVERLAY_POLICY: OverlayPolicy = { mode: "HIGHLIGHT", temporaryReferenceWhenLayerHidden: true, dimUnrelatedAutomaticObjects: false };
export const OVERLAY_BUDGET = { mobile: { total: 8, labels: 5, trendlines: 2, zones: 3, events: 2, guides: 1 }, desktop: { total: 12, labels: 8, trendlines: 3, zones: 5, events: 4, guides: 1 } } as const;
export class ChartObjectRegistry {
  private readonly objects = new Map<string, RegisteredChartObject>();
  register(object: RegisteredChartObject): void { this.objects.set(object.objectId, object); }
  get(objectId: string): RegisteredChartObject | undefined { return this.objects.get(objectId); }
  list(): readonly RegisteredChartObject[] { return [...this.objects.values()]; }
}
export function materializeOverlay(registry: ChartObjectRegistry, sourceObjectId: string, label: string, policy: OverlayPolicy = DEFAULT_OVERLAY_POLICY): OverlayOperation[] {
  if (policy.mode === "TEXT_ONLY") return [];
  const source = registry.get(sourceObjectId);
  if (source?.visibleByLayer) return [{ type: "EMPHASIZE_EXISTING", objectId: sourceObjectId }];
  if (source && policy.temporaryReferenceWhenLayerHidden) return [{ type: "DRAW_TEMP_REFERENCE", objectId: sourceObjectId, label }];
  if (source) return [];
  return [{ type: "DRAW_DERIVED_OVERLAY", objectId: sourceObjectId, label }];
}
