import { describe, expect, it } from "vitest";
import type { AutoFibSnapshot } from "@/auto-fib";
import { otherTimeframeFibSnapshotSources } from "./mtfFibConfluence";

const snapshot = (timeframe: string): AutoFibSnapshot => ({
  snapshotId: `fib:${timeframe}`,
  anchorVersion: 1,
  symbol: "BTCUSDT",
  timeframe,
  profile: { analysisType: "standard", profileVersion: "v1" },
  input: "wick",
  orientation: "movement-direction",
  direction: "bullish",
  start: { index: 1, time: 1, price: 90, kind: "low", confirmedAtIndex: 2 },
  end: { index: 3, time: 3, price: 110, kind: "high", confirmedAtIndex: 4 },
  levels: [
    { ratio: 0.5, rawPrice: 100, displayPrice: 100, role: "retracement" },
    { ratio: 0.618, rawPrice: 97.64, displayPrice: 97.64, role: "retracement" },
  ],
  calculatedAt: 10,
  sourceBarCutoffIndex: 9,
  completionPolicyId: "test",
});

describe("MTF Fib confluence sources", () => {
  it("does not allow the primary Fib snapshot to reinforce itself", () => {
    expect(otherTimeframeFibSnapshotSources(snapshot("4H"), "4H")).toEqual([]);
  });

  it("maps a different-timeframe Fib snapshot to explicit MTF evidence", () => {
    expect(otherTimeframeFibSnapshotSources(snapshot("1D"), "4H")).toEqual([
      { source: "other-timeframe-fib", timeframe: "1D", price: 100, strength: 1, referenceId: "fib:1D:0.5" },
      { source: "other-timeframe-fib", timeframe: "1D", price: 97.64, strength: 1, referenceId: "fib:1D:0.618" },
    ]);
  });
});
