import type { AnnotationCandidate } from "./annotation-materializer";
import { resolveLabelCollision, type LabelCandidate } from "./label-collision";

export interface AnnotationLabelPlacement { top: number; side: "left" | "right"; }
type PositionedAnnotation = AnnotationCandidate & { labelPlacement?: AnnotationLabelPlacement };

export function collisionFilteredLabels(candidates: readonly AnnotationCandidate[], viewportWidth: number, priceToCoordinate?: (candidate: AnnotationCandidate) => number | null): readonly PositionedAnnotation[] {
  const labels: LabelCandidate<PositionedAnnotation>[] = candidates.filter((candidate) => candidate.label).map((candidate, index) => {
    const coordinate = priceToCoordinate?.(candidate);
    const side = index % 2 === 0 ? "right" : "left";
    const top = Number.isFinite(coordinate) ? Math.max(8, (coordinate as number) - 7) : 32 + Math.floor(index / 2) * 18;
    const left = side === "right" ? Math.max(0, viewportWidth - 84) : 8;
    return { id: candidate.id, value: { ...candidate, labelPlacement: { top, side } }, priority: candidate.priority, rect: { left, top, width: 70, height: 14 } };
  });
  const accepted = new Map(resolveLabelCollision(labels).map((label) => [label.id, label.value]));
  return candidates.map((candidate) => candidate.label ? accepted.get(candidate.id) ?? { ...candidate, label: undefined } : candidate);
}
