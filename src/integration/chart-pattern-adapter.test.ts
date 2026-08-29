import { describe, expect, it } from "vitest";
import type { EngineSnapshot } from "@/core/types";
import type { ChartPatternSnapshot, RecognizedChartPattern } from "@/engines/chart-patterns";
import { adaptChartPatterns } from "./chart-pattern-adapter";

function pattern(state: RecognizedChartPattern["state"]): RecognizedChartPattern {
  return {
    id: "chart-pattern:symmetrical_triangle:test",
    type: "SYMMETRICAL_TRIANGLE",
    state,
    bias: "NEUTRAL",
    score: 0.8,
    upper: { anchorAId: "h1", anchorBId: "h3", anchorAIndex: 2, anchorBIndex: 10, slope: -0.25, intercept: 110.5, currentPrice: 107 },
    lower: { anchorAId: "l1", anchorBId: "l3", anchorAIndex: 3, anchorBIndex: 11, slope: 1, intercept: 87, currentPrice: 101 },
    pivotIds: ["h1", "h2", "h3", "l1", "l2", "l3"],
    startIndex: 2,
    formedAtIndex: 12,
    formedAtCloseTime: 13_000,
    apexIndex: 18.8,
    startWidth: 21,
    currentWidth: 6,
    ...(state === "IN_FORCE" ? {} : { breakoutCloseTime: 15_000, breakoutIndex: 14 }),
  };
}

function snapshot(state: RecognizedChartPattern["state"]): EngineSnapshot<ChartPatternSnapshot> {
  return {
    engineId: "CHART_PATTERNS",
    engineVersion: "1.0.0",
    snapshotId: "pattern-snapshot",
    sourceBarCutoffIndex: 14,
    sourceBarCutoffTime: 15_000,
    asOfCloseTime: 15_000,
    inputFingerprint: "input",
    configFingerprint: "config",
    provisional: false,
    payload: { atr: 1, tolerance: 0.2, patterns: [pattern(state)] },
  };
}

describe("chart pattern adapter", () => {
  it("registers only the two pattern boundaries while a pattern is in force", () => {
    const result = adaptChartPatterns(snapshot("IN_FORCE"));
    expect(result.levels).toEqual([]);
    expect(result.evidence).toEqual([]);
    expect(result.objects).toEqual([
      expect.objectContaining({ rendererKind: "LINE", objectId: expect.stringContaining(":upper") }),
      expect.objectContaining({ rendererKind: "LINE", objectId: expect.stringContaining(":lower") }),
    ]);
  });

  it("adds one breakout event object for a recent played-out transition", () => {
    const result = adaptChartPatterns(snapshot("BREAKOUT_UP"));
    expect(result.objects).toHaveLength(3);
    expect(result.objects.at(-1)).toMatchObject({
      sourceEngine: "CHART_PATTERNS",
      sourceSnapshotId: "pattern-snapshot",
      rendererKind: "EVENT",
    });
  });

  it("does not create route evidence or objects when no actionable pattern remains", () => {
    const source = snapshot("IN_FORCE");
    const empty: EngineSnapshot<ChartPatternSnapshot> = {
      ...source,
      payload: { ...source.payload!, patterns: [] },
    };
    expect(adaptChartPatterns(empty)).toEqual({ levels: [], evidence: [], objects: [] });
  });
});
