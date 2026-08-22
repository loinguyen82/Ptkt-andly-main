// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadDashboardAnalysisTab,
  loadDashboardChartMode,
  saveDashboardAnalysisTab,
  saveDashboardChartMode,
} from "./dashboard-preferences";

describe("dashboard preferences", () => {
  beforeEach(() => localStorage.clear());

  it("normalizes unsupported stored values", () => {
    localStorage.setItem("spidertrend-analysis-tab", "invented");
    localStorage.setItem("spidertrend-chart-mode-v1", "invented");
    expect(loadDashboardAnalysisTab()).toBe("scenario");
    expect(loadDashboardChartMode()).toBe("simple");
  });

  it("round-trips supported preferences", () => {
    saveDashboardAnalysisTab("flow");
    saveDashboardChartMode("full");
    expect(loadDashboardAnalysisTab()).toBe("flow");
    expect(loadDashboardChartMode()).toBe("full");
  });

  it("falls back when browser storage throws", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(loadDashboardAnalysisTab()).toBe("scenario");
    expect(loadDashboardChartMode()).toBe("simple");
    expect(() => saveDashboardAnalysisTab("scenario")).not.toThrow();
    expect(() => saveDashboardChartMode("full")).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });
});
