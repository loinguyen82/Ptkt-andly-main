import type { MoveInterval, StructuralPoint } from "./types";

/**
 * Each interval is A → B. B is already a causal structural point: its
 * `confirmedAtIndex` is the first closed bar where the detector has enough
 * right-side evidence to confirm that extreme. Therefore A → B is a completed
 * move as soon as B is confirmed. Waiting for a later opposite point C would
 * make Auto Fib trail the market by one full structural swing.
 *
 * Confirmation bars remain outside the normalized Fib price range.
 */
export function buildMoveIntervals(points: readonly StructuralPoint[]): MoveInterval[] {
  return points.slice(1).map((_endPoint, offset) => {
    const start = points[offset];
    const end = points[offset + 1];
    const following = points[offset + 2];

    if (start.kind === end.kind || (following && end.kind === following.kind)) {
      throw new Error("Structural points must alternate");
    }

    return {
      structuralStartIndex: start.index,
      structuralEndIndex: end.index,
      direction: start.kind === "low" ? "bullish" : "bearish",
      rangeStartIndex: start.index,
      rangeEndIndex: end.index,
      completedAtIndex: end.confirmedAtIndex,
      completionPolicyId: "end-structural-point-confirmed",
    };
  });
}
