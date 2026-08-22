import { describe, expect, it } from "vitest";
import { buildMoveIntervals } from "./interval-builder";
import { normalizeMoveInterval } from "./normalizer";

const points = [
  { index: 1, time: 1, price: 110, kind: "high" as const, source: "wick" as const, confirmedAtIndex: 3, profileVersion: "test" },
  { index: 4, time: 4, price: 90, kind: "low" as const, source: "wick" as const, confirmedAtIndex: 6, profileVersion: "test" },
  { index: 7, time: 7, price: 100, kind: "high" as const, source: "wick" as const, confirmedAtIndex: 9, profileVersion: "test" },
];
const candles = Array.from({ length: 12 }, (_, index) => ({ time: index, open: 100, high: index === 10 ? 200 : 110 - index, low: index === 4 ? 80 : index === 11 ? 1 : 90 + index, close: 100, isClosed: true }));

describe("completed Auto Fib interval", () => {
  it("uses C only as confirmation, never normalization range", () => {
    const [interval] = buildMoveIntervals(points);
    expect(interval).toMatchObject({ rangeStartIndex: 1, rangeEndIndex: 4, structuralEndIndex: 4, completedAtIndex: 9 });
    const move = normalizeMoveInterval({ candles, interval, input: "wick", completedAtIndex: interval.completedAtIndex });
    expect(move?.end.index).toBeLessThan(interval.completedAtIndex);
    expect(move?.end.index).toBeLessThanOrEqual(interval.rangeEndIndex);
  });

  it("emits the last A to B interval for non-structural completion policies", () => {
    const intervals = buildMoveIntervals(points);
    expect(intervals).toHaveLength(2);
    expect(intervals[1]).toMatchObject({ structuralStartIndex: 4, structuralEndIndex: 7, completedAtIndex: -1 });
  });

  it("normalizes through a terminal extension extreme but never through confirmation or later bars", () => {
    const interval = {
      ...buildMoveIntervals(points)[1],
      rangeEndIndex: 10,
      completedAtIndex: 11,
      completionPolicyId: "failure-to-extend-1",
    };

    const move = normalizeMoveInterval({ candles, interval, input: "wick", completedAtIndex: 11 });

    expect(move?.end).toMatchObject({ index: 10, price: 200, confirmedAtIndex: 11 });
  });
});
