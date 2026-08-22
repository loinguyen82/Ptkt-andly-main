import { describe, expect, it, vi } from "vitest";
import { runWalkForward, type WalkForwardScenarioBuilder } from "./walk-forward";
import type { Candle } from "@/core/types";

const candles: Candle[] = Array.from({ length: 50 }, (_, index) => ({
  openTime: index * 10,
  closeTime: index * 10 + 1,
  open: 100,
  high: 110,
  low: 90,
  close: index % 2 ? 106 : 104,
  volume: 1,
  closed: true,
}));
const cluster = (id: string, price: number) => ({
  id,
  zone: { low: price, high: price },
  members: [],
  independentSourceCount: 0,
  strengthScore: 1,
});
const scenario: WalkForwardScenarioBuilder = (context) => ({
  modelSnapshotId: `trained-through:${context.trainCandles.at(-1)?.closeTime}`,
  direction: "BULLISH",
  trigger: cluster("trigger", 101),
  invalidation: cluster("invalid", 80),
  targetX: cluster("target", 108),
  predictedProbability: 0.75,
});
const input = {
  segment: { symbol: "BTC", timeframe: "1H", regime: "X", engineVersion: "1" },
  candles,
  tickSize: 0.1,
  trainBars: 20,
  testBars: 10,
  stepBars: 10,
  buildScenario: scenario,
};

describe("walk-forward calibration", () => {
  it("rebuilds a scenario from each training slice before evaluating its out-of-sample window", () => {
    const builder = vi.fn(scenario);
    const result = runWalkForward({ ...input, buildScenario: builder });
    expect(result.windows).toEqual([
      { trainStart: 0, testStart: 20, testEnd: 30 },
      { trainStart: 10, testStart: 30, testEnd: 40 },
      { trainStart: 20, testStart: 40, testEnd: 50 },
    ]);
    expect(builder).toHaveBeenCalledTimes(3);
    expect(builder.mock.calls[0][0].trainCandles).toEqual(candles.slice(0, 20));
    expect(builder.mock.calls[0][0].trainCandles.at(-1)?.closeTime).toBeLessThan(candles[20].openTime);
    expect(result.evaluations.every((evaluation) => evaluation.status === "EVALUATED")).toBe(true);
  });

  it("changes the learned levels and OOS result when the training data changes", () => {
    const learnedBuilder: WalkForwardScenarioBuilder = (context) => {
      const average = context.trainCandles.reduce((sum, candle) => sum + candle.close, 0) / context.trainCandles.length;
      const trigger = average > 150 ? 150 : 101;
      return {
        modelSnapshotId: `model:${trigger}`,
        direction: "BULLISH",
        trigger: cluster(`trigger:${trigger}`, trigger),
        invalidation: cluster(`invalid:${trigger}`, trigger - 20),
        targetX: cluster(`target:${trigger}`, trigger + 7),
        predictedProbability: 0.75,
      };
    };
    const modified = candles.map((candle, index) => index < 20
      ? { ...candle, open: 200, high: 201, low: 199, close: 200 }
      : candle);
    const baseline = runWalkForward({ ...input, stepBars: 30, buildScenario: learnedBuilder });
    const changed = runWalkForward({ ...input, candles: modified, stepBars: 30, buildScenario: learnedBuilder });
    expect(baseline.evaluations[0].modelSnapshotId).toBe("model:101");
    expect(changed.evaluations[0].modelSnapshotId).toBe("model:150");
    expect(baseline.report.sampleCount).toBe(1);
    expect(changed.report.sampleCount).toBe(0);
  });

  it("accepts only scenarios fingerprinted from the exact training cutoff", () => {
    const verifiedBuilder: WalkForwardScenarioBuilder = (context) => ({
      ...scenario(context)!,
      trainingCutoffCloseTime: context.trainingCutoffCloseTime,
      trainingFingerprint: context.trainingFingerprint,
    });
    const result = runWalkForward({ ...input, buildScenario: verifiedBuilder });

    expect(result.report.walkForward?.provenanceVerifiedCount).toBe(3);
    expect(result.report.walkForward?.provenanceUnverifiedCount).toBe(0);
    expect(result.evaluations.every((evaluation) => evaluation.provenance === "VERIFIED")).toBe(true);
  });

  it("rejects a scenario whose claimed training cutoff reaches into the future", () => {
    const lookaheadBuilder: WalkForwardScenarioBuilder = (context) => ({
      ...scenario(context)!,
      trainingCutoffCloseTime: context.trainingCutoffCloseTime + 10,
      trainingFingerprint: context.trainingFingerprint,
    });
    const result = runWalkForward({ ...input, buildScenario: lookaheadBuilder });

    expect(result.report.sampleCount).toBe(0);
    expect(result.report.walkForward?.lookaheadRejectedCount).toBe(3);
    expect(result.evaluations.every((evaluation) => evaluation.reason === "TRAINING_PROVENANCE_MISMATCH")).toBe(true);
    expect(result.gate.allowed).toBe(false);
  });
});

describe("walk-forward input guards", () => {
  it("rejects a zero step instead of entering a non-terminating loop", () => {
    expect(() => runWalkForward({ ...input, stepBars: 0 })).toThrow("stepBars");
  });

  it("rejects an invalid tick size at the calibration boundary", () => {
    expect(() => runWalkForward({ ...input, tickSize: 0 })).toThrow("tickSize");
  });
});
