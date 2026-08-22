// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { loadCalibrationSummaries, saveCalibrationSummary } from "./calibration-storage";

const report = { version: "calibration:1", segment: { symbol: "BTC", timeframe: "1H", regime: "TREND", engineVersion: "1" }, sampleCount: 100, reliabilityError: 0.05, confidenceIntervalWidth: 0.1 };

describe("calibration storage validation", () => {
  beforeEach(() => localStorage.clear());

  it("filters malformed persisted reports", () => {
    localStorage.setItem("spidertrend-calibration-summaries-v2", JSON.stringify([{ ...report, reliabilityError: null }, report]));
    expect(loadCalibrationSummaries()).toEqual([report]);
  });

  it("replaces the same segment instead of growing duplicates", () => {
    saveCalibrationSummary(report);
    saveCalibrationSummary({ ...report, sampleCount: 120 });
    expect(loadCalibrationSummaries()).toEqual([{ ...report, sampleCount: 120 }]);
  });
});
