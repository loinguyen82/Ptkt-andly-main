import type { AnnotationCandidate } from "./annotation-materializer";
export type SemanticZoom = "FAR" | "NORMAL" | "NEAR";
export function filterBySemanticZoom(candidates: readonly AnnotationCandidate[], zoom: SemanticZoom): readonly AnnotationCandidate[] { if (zoom === "NORMAL") return candidates; if (zoom === "FAR") return candidates.filter((candidate) => candidate.kind !== "EVENT" && candidate.id !== "target-y" && candidate.id !== "target-z"); return candidates; }
export function semanticZoomFromBarSpacing(barSpacing: number): SemanticZoom { return barSpacing < 4 ? "FAR" : barSpacing > 11 ? "NEAR" : "NORMAL"; }
