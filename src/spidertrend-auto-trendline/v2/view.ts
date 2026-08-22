import type { QualityAllocation, RankedTrendline } from "./types.js";

export interface QualityViewState {
  activeQuality: "ALL" | "MORE" | "MOST_RELEVANT";
  lockedGeometryIds: Set<string>;
  removedGeometryIds: Set<string>;
  hiddenTrendSetKeys: Set<string>;
}

export function resolveVisibleIds(
  lines: readonly RankedTrendline[],
  quality: QualityAllocation,
  state: QualityViewState,
): string[] {
  const selected = state.activeQuality === "ALL"
    ? quality.allIds
    : state.activeQuality === "MORE"
      ? quality.moreIds
      : quality.mostRelevantIds;

  const result = new Set<string>();
  for (const id of selected) result.add(id);
  for (const id of state.lockedGeometryIds) result.add(id);

  const byId = new Map(lines.map(line => [line.geometry.id, line]));
  return [...result].filter(id => {
    if (state.removedGeometryIds.has(id)) return false;
    const line = byId.get(id);
    if (!line) return false;
    return !line.allTrendSetMemberships.some(key => state.hiddenTrendSetKeys.has(key));
  });
}

export function removeAllRelated(
  line: RankedTrendline,
  hiddenTrendSetKeys: Set<string>,
  ownership: "OWNER_ONLY" | "ALL_MEMBERSHIPS" = "OWNER_ONLY",
): void {
  if (ownership === "OWNER_ONLY") {
    if (line.ownerTrendSetKey) hiddenTrendSetKeys.add(line.ownerTrendSetKey);
    return;
  }
  for (const key of line.allTrendSetMemberships) hiddenTrendSetKeys.add(key);
}
