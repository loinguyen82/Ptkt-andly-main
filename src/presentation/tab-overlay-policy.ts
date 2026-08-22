import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { filterBySemanticZoom, type SemanticZoom } from "./semantic-zoom";
import type { PresentationSettings } from "./presentation-settings";
import { DESKTOP_BUDGET, MOBILE_BUDGET, selectAnnotations, type AnnotationCandidate } from "./annotation-materializer";
import { type ChartObjectRegistry, materializeOverlay } from "./non-invasive-layer-bridge";
export type AnalysisTabId = "trend" | "price" | "flow" | "scenario";
export interface TabOverlayContext { registry: ChartObjectRegistry; mobile: boolean; presentation?: PresentationSettings; zoom?: SemanticZoom; pinnedIds?: ReadonlySet<string>; }
const levelCandidate = (id: string, cluster: LevelCluster | undefined, label: string, priority: number, context: TabOverlayContext): AnnotationCandidate[] => {
  if (!cluster) return [];
  const registeredMembers = cluster.members.filter((member) => context.registry.get(member.id));
  const registeredMember = registeredMembers.find((member) => context.registry.get(member.id)?.visibleByLayer) ?? registeredMembers[0];
  const sourceObjectId = registeredMember?.id ?? `route-node:${id}:${cluster.id}`;
  const operation = materializeOverlay(context.registry, sourceObjectId, label, { mode: context.presentation?.mode ?? "HIGHLIGHT", temporaryReferenceWhenLayerHidden: context.presentation?.temporaryReferenceWhenLayerHidden ?? true, dimUnrelatedAutomaticObjects: context.presentation?.dimUnrelatedAutomaticObjects ?? false })[0];
  return operation ? [{ id, kind: "LEVEL", priority, label, operation }] : [];
};
const guideCandidate = (cluster: LevelCluster | undefined, context: TabOverlayContext): AnnotationCandidate[] => cluster ? [{ id: "scenario-guide", kind: "SCENARIO_GUIDE", priority: 85, label: "⇢", operation: { type: "DRAW_DERIVED_OVERLAY", objectId: `scenario-guide:${cluster.id}`, label: "⇢" } }] : [];
const flowCandidate = (id: string, zone: { low: number; high: number } | undefined, label: string, priority: number): AnnotationCandidate[] => zone ? [{ id, kind: "LEVEL", priority, label, operation: { type: "DRAW_DERIVED_OVERLAY", objectId: `flow:${id}`, label } }] : [];
const alternativeCandidate = (snapshot: FourTabAnalysisSnapshot, context: TabOverlayContext): AnnotationCandidate[] => {
  const branch = snapshot.decisionScenario.branches?.find((item) => item.type === "ALTERNATIVE");
  return branch ? [
    ...levelCandidate("alternative-checkpoint", branch.checkpoint, "Phương án khác", 45, context),
    ...levelCandidate("alternative-target", branch.targetX, "Đích phương án khác", 40, context),
    ...levelCandidate("alternative-invalidation", branch.invalidation, "Bỏ phương án khác", 50, context),
  ] : [];
};
export function selectTabAnnotations(tab: AnalysisTabId, snapshot: FourTabAnalysisSnapshot, context: TabOverlayContext): readonly AnnotationCandidate[] {
  if (context.presentation?.mode === "TEXT_ONLY") return [];
  const candidates = (tab === "trend"
    ? [
        ...flowCandidate("protected", snapshot.directionStructure.protectedLevel, "Mốc giữ hướng", 95),
        ...levelCandidate("invalidation", snapshot.directionStructure.invalidation ? { id: "structure-invalidation", zone: snapshot.directionStructure.invalidation, members: [], independentSourceCount: 1, strengthScore: 1 } : undefined, "Bỏ kịch bản", 100, context),
      ]
    : tab === "price"
      ? [
          ...levelCandidate("checkpoint", snapshot.priceMap.checkpoint, "Vùng chờ", 90, context),
          ...levelCandidate("target-x", snapshot.priceMap.targetX, "Mục tiêu gần", 95, context),
          ...levelCandidate("target-y", snapshot.priceMap.targetY, "Mục tiêu tiếp", 65, context),
          ...levelCandidate("target-z", snapshot.priceMap.targetZ, "Mục tiêu xa", 55, context),
          ...levelCandidate("invalidation", snapshot.priceMap.invalidation, "Bỏ kịch bản", 100, context),
        ]
      : tab === "flow"
        ? [
            ...flowCandidate("poc", snapshot.participationLiquidity.poc, "Giá giao dịch nhiều", 75),
            ...flowCandidate("liquidity", snapshot.participationLiquidity.liquidityZones?.[0], "Vùng dễ biến động", 70),
          ]
        : tab === "scenario"
          ? [
              ...guideCandidate(snapshot.decisionScenario.targetX, context),
              ...levelCandidate("checkpoint", snapshot.priceMap.checkpoint, "Vùng chờ", 90, context),
              ...levelCandidate("target-x", snapshot.decisionScenario.targetX, "Mục tiêu gần", 95, context),
              ...levelCandidate("invalidation", snapshot.decisionScenario.invalidation, "Bỏ kịch bản", 100, context),
              ...alternativeCandidate(snapshot, context),
            ]
          : []).map((candidate) => ({ ...candidate, pinned: context.pinnedIds?.has(candidate.id) }));
  return selectAnnotations(filterBySemanticZoom(candidates, context.zoom ?? "NORMAL"), context.mobile ? MOBILE_BUDGET : DESKTOP_BUDGET);
}
