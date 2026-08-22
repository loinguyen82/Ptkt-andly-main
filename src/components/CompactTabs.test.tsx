// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import AnalysisTabStrip from "./AnalysisTabStrip";
import { normalizeAnalysisTab } from "./analysis-tab-model";
import SignalTabs from "./SignalTabs";

describe("compact dashboard navigation", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps supported four-tab selections and migrates legacy values to scenario", () => {
    expect(normalizeAnalysisTab("trend")).toBe("trend");
    expect(normalizeAnalysisTab("price")).toBe("price");
    expect(normalizeAnalysisTab("flow")).toBe("flow");
    expect(normalizeAnalysisTab("scenario")).toBe("scenario");
    expect(normalizeAnalysisTab("plan")).toBe("scenario");
    expect(normalizeAnalysisTab("sidekick")).toBe("scenario");
    expect(normalizeAnalysisTab(null)).toBe("scenario");
  });

  it("shows the four analysis views with keyboard navigation", () => {
    const onChange = vi.fn();
    render(<AnalysisTabStrip activeTab="trend" onTabChange={onChange} />);

    expect(screen.getAllByRole("tab")).toHaveLength(4);
    const trend = screen.getByRole("tab", { name: "Xu hướng" });
    expect(trend.getAttribute("aria-selected")).toBe("true");
    expect(trend.classList.contains("ui-pressable")).toBe(true);
    expect(trend.querySelector(".ui-tab-indicator")).toBeTruthy();

    fireEvent.keyDown(trend, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("price");
    fireEvent.keyDown(trend, { key: "End" });
    expect(onChange).toHaveBeenCalledWith("scenario");
  });

  it("keeps market data, scanner, and settings as stable tool tabs", () => {
    const onChange = vi.fn();
    render(<SignalTabs activeTab="market" onTabChange={onChange} />);

    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: "Thị trường" }).querySelector(".ui-tab-indicator")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Bộ quét" }));
    expect(onChange).toHaveBeenCalledWith("scanner");
    fireEvent.keyDown(screen.getByRole("tab", { name: "Thị trường" }), { key: "End" });
    expect(onChange).toHaveBeenCalledWith("settings");
  });
});
