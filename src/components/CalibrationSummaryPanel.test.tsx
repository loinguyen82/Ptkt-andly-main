// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { saveCalibrationSummary } from "@/calibration/calibration-storage";
import CalibrationSummaryPanel from "./CalibrationSummaryPanel";

describe("CalibrationSummaryPanel", () => {
  beforeEach(() => localStorage.clear());

  it("re-reads the saved report when the sibling calibration revision advances", () => {
    const view = render(<CalibrationSummaryPanel symbol="BTC/USDT" timeframe="4H" revision={0} />);
    expect(view.container.textContent).toContain("Chưa chạy");

    saveCalibrationSummary({
      version: "calibration:1",
      segment: {
        symbol: "BTC/USDT",
        timeframe: "4H",
        regime: "FOUR_TAB_TRAIN_SLICE_OOS",
        engineVersion: "v2.3-oos",
      },
      sampleCount: 42,
      reliabilityError: 0.05,
      confidenceIntervalWidth: 0.1,
      meanPredictedProbability: 0.6,
      observedHitRate: 0.55,
    });

    view.rerender(<CalibrationSummaryPanel symbol="BTC/USDT" timeframe="4H" revision={1} />);
    expect(view.container.textContent).toContain("Đã xem lại 42 kết quả");
  });
});
