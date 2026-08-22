import type { MoveInterval, StructuralPoint } from "./types";

/**
 * Each interval is A → B. When available, the next opposite point C is stored
 * as the default completion candidate, but the final A → B interval is also
 * emitted so time/deviation completion policies can evaluate it without C.
 * Confirmation bars are deliberately outside the normalized Fib range.
 */
export function buildMoveIntervals(points: readonly StructuralPoint[]): MoveInterval[] {
  return points.slice(1).map((_endPoint, offset) => {
    const start = points[offset];
    const end = points[offset + 1];
    const confirmation = points[offset + 2];

    if (start.kind === end.kind || (confirmation && end.kind === confirmation.kind)) {
      throw new Error("Structural points must alternate");
    }

    return {
      structuralStartIndex: start.index,
      structuralEndIndex: end.index,
      direction: start.kind === "low" ? "bullish" : "bearish",
      rangeStartIndex: start.index,
      rangeEndIndex: end.index,
      completedAtIndex: confirmation?.confirmedAtIndex ?? -1,
      completionPolicyId: "next-opposite-structural-point",
    };
  });
}
