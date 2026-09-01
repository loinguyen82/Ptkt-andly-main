// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TRENDLINE_UI_SETTINGS, loadTrendlineUiSettings, normalizeTrendlineUiSettings, saveTrendlineUiSettings } from "./trendlineSettings";

describe("trendline UI settings", () => {
  beforeEach(() => localStorage.clear());

  it("validates and clamps persisted values", () => {
    expect(normalizeTrendlineUiSettings({ analysisType: "BAD", drawingInput: "BAD", qualityMode: "BAD", minimumScore: 120, primaryLineCount: -5, nearTouchAtrFactor: Number.NaN })).toEqual({
      ...DEFAULT_TRENDLINE_UI_SETTINGS,
      minimumScore: 100,
      primaryLineCount: 1,
    });
    expect(normalizeTrendlineUiSettings({ ...DEFAULT_TRENDLINE_UI_SETTINGS, analysisType: "enhanced" }).analysisType).toBe("enhanced");
    expect(normalizeTrendlineUiSettings({ ...DEFAULT_TRENDLINE_UI_SETTINGS, analysisType: "original" }).analysisType).toBe("original");
  });

  it("falls back when stored JSON or storage access is unavailable", () => {
    localStorage.setItem("ptkt-trendline-settings", "{");
    expect(loadTrendlineUiSettings()).toEqual(DEFAULT_TRENDLINE_UI_SETTINGS);
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(loadTrendlineUiSettings()).toEqual(DEFAULT_TRENDLINE_UI_SETTINGS);
    expect(() => saveTrendlineUiSettings(DEFAULT_TRENDLINE_UI_SETTINGS)).not.toThrow();
    get.mockRestore(); set.mockRestore();
  });
});
