// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FourTabAnalysisSnapshot } from "@/integration/four-tab-snapshot-v2";
import AnalysisStatusBadge from "./AnalysisStatusBadge";
import { analysisStatus } from "./analysis-status";

const snapshot = (missingTimeframes: readonly string[] = []): FourTabAnalysisSnapshot => ({
  snapshotId: "snapshot",
  symbol: "BTCUSDT",
  primaryTimeframe: "1H",
  asOfCloseTime: 1,
  dataCoverage: { availableTimeframes: ["1H"], missingTimeframes, sourceCutoffs: { "1H": 1 }, label: missingTimeframes.length ? "KHÁ ĐẦY ĐỦ" : "ĐẦY ĐỦ" },
  engineSnapshotIds: {},
  directionStructure: { label: "x", direction: "NEUTRAL", reason: "x" },
  priceMap: {},
  participationLiquidity: { label: "x", reason: "x", partial: false },
  decisionScenario: { state: "NO_TRADE", direction: "NEUTRAL", confidence: "Thấp" },
});

describe("AnalysisStatusBadge", () => {
  it("distinguishes loading, current, partial, and retained-after-error states", () => {
    expect(analysisStatus(null).label).toBe("Đang phân tích");
    expect(analysisStatus(snapshot()).label).toBe("Đã cập nhật");
    expect(analysisStatus(snapshot(["4H"]))).toMatchObject({ label: "Thiếu một phần dữ liệu", tone: "warning" });
    expect(analysisStatus({ ...snapshot(), dataCoverage: { ...snapshot().dataCoverage!, mtfContext: { lowerTiming: "MISSING", higherRegime: "AVAILABLE", counterTrend: false } } })).toMatchObject({ label: "Ngữ cảnh MTF một phần", tone: "warning" });
    expect(analysisStatus(snapshot(), new Error("engine failed"))).toMatchObject({ label: "Giữ bản trước · lỗi cập nhật", tone: "negative", detail: "engine failed" });
  });

  it("announces an analysis failure instead of presenting retained data as fresh", () => {
    render(<AnalysisStatusBadge snapshot={snapshot()} error={new Error("engine failed")} />);
    expect(screen.getByRole("alert").textContent).toContain("lỗi cập nhật");
    expect(screen.getByRole("alert").getAttribute("title")).toBe("engine failed");
  });
});
