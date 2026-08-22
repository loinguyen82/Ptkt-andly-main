import type { OverlayOperation } from "./non-invasive-layer-bridge";
import type { AnnotationCandidate } from "./annotation-materializer";
export interface MaterializedOverlay { id: string; label?: string; operation: OverlayOperation; }
export function materializeOperations(candidates: readonly AnnotationCandidate[]): readonly MaterializedOverlay[] { return candidates.map((candidate) => ({ id: candidate.id, label: candidate.label, operation: candidate.operation })); }
