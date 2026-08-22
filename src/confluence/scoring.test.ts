import { describe, expect, it } from "vitest";
import { fibConfluenceEngine } from "./engine";
import { scoreFibConfluence } from "./scoring";
import type { FibConfluenceConfig, FibConfluenceSource } from "./types";
import type { AutoFibSnapshot } from "@/auto-fib";

const sources = ["pivot", "support-resistance", "ichimoku", "trendline", "channel", "supply-demand", "market-target", "pending-order", "bank-level", "previous-high-low", "other-timeframe-fib"] as const satisfies readonly FibConfluenceSource[];
const config: FibConfluenceConfig = {
  minimumScore: 1,
  minimumFamilies: 1,
  diversityWeight: 0.2,
  sourceWeights: Object.fromEntries(sources.map((source) => [source, 1])) as Record<FibConfluenceSource, number>,
  tolerance: { tickMultiple: 2, basisPoints: 0 },
};

const snapshot = {
  snapshotId: "fib-1",
  anchorVersion: 1,
  symbol: "BTCUSDT",
  timeframe: "1H",
  profile: { analysisType: "standard", profileVersion: "v1" },
  input: "wick",
  orientation: "movement-direction",
  direction: "bullish",
  start: { index: 1, time: 1, price: 90, kind: "low", confirmedAtIndex: 2 },
  end: { index: 3, time: 3, price: 110, kind: "high", confirmedAtIndex: 4 },
  levels: [{ ratio: 0.5, rawPrice: 100, displayPrice: 100, role: "retracement" }],
  calculatedAt: 10,
  sourceBarCutoffIndex: 9,
  completionPolicyId: "test",
} satisfies AutoFibSnapshot;

describe("Fib confluence", () => {
  it("ignores malformed source levels instead of poisoning the score with NaN", () => {
    const result = scoreFibConfluence(100, [
      { source: "pivot", price: Number.NaN, strength: 1 },
      { source: "trendline", price: 100, strength: Number.POSITIVE_INFINITY },
      { source: "ichimoku", price: 100, strength: 1 },
    ], config, 0.5);
    expect(result.score).toBeCloseTo(1.2);
    expect(result.evidence).toHaveLength(1);
    expect(result.evidence[0].source).toBe("ichimoku");
  });

  it("changes evaluation identity when evidence changes", () => {
    const first = fibConfluenceEngine.evaluate(snapshot, [{ source: "pivot", price: 100, strength: 1 }], config, 0.5);
    const second = fibConfluenceEngine.evaluate(snapshot, [{ source: "pivot", price: 100.5, strength: 1 }], config, 0.5);
    expect(second.evaluationId).not.toBe(first.evaluationId);
  });

  it("rejects invalid tolerance inputs", () => {
    expect(() => scoreFibConfluence(100, [], config, 0)).toThrow("tickSize");
  });
});
