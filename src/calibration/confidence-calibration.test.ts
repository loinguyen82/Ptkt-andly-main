import { describe, expect, it } from "vitest";
import { probabilityGate } from "@/calibration/confidence-calibration";
import { aggregateCalibration } from "@/calibration/trace-aggregation";
import { labelOutcome } from "@/replay/replay-runner";
import type { Candle } from "@/core/types";

const candle: Candle = {
  openTime: 1,
  closeTime: 2,
  open: 100,
  high: 110,
  low: 95,
  close: 105,
  volume: 1,
  closed: true,
};

describe("replay metrics and calibration gates", () => {
  it("records MFE/MAE without changing intrabar ambiguity", () => {
    const outcome = labelOutcome([candle], 120, 90, true);
    expect(outcome.mfe).toBe(5);
    expect(outcome.mae).toBe(-10);
  });

  it("blocks probability without sufficient calibration", () => {
    expect(probabilityGate({
      version: "1",
      segment: { symbol: "BTC", timeframe: "1H", regime: "TREND_UP", engineVersion: "2" },
      sampleCount: 99,
      reliabilityError: 0.01,
      confidenceIntervalWidth: 0.01,
    }).allowed).toBe(false);
  });

  it("rejects non-finite metrics instead of accidentally opening the gate", () => {
    expect(probabilityGate({
      version: "1",
      segment: { symbol: "BTC", timeframe: "1H", regime: "TREND_UP", engineVersion: "2" },
      sampleCount: 100,
      reliabilityError: Number.NaN,
      confidenceIntervalWidth: 0.01,
    }).allowed).toBe(false);
  });
});

describe("calibration reliability", () => {
  it("blocks a deliberately overconfident model even with a large sample", () => {
    const observations = Array.from({ length: 200 }, (_, index) => ({
      predictedProbability: 0.9,
      trace: {
        scenarioId: `scenario:${index}`,
        points: [],
        outcome: { outcome: "INVALIDATED" as const, ambiguousIntrabarOrder: false },
      },
    }));
    const report = aggregateCalibration(
      { symbol: "BTC", timeframe: "1H", regime: "TREND_UP", engineVersion: "2" },
      observations,
    );
    expect(report.reliabilityError).toBeCloseTo(0.9);
    expect(report.brierScore).toBeCloseTo(0.81);
    expect(probabilityGate(report).allowed).toBe(false);
  });
});
