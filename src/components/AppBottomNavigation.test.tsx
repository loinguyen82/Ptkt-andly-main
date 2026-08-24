// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import AppBottomNavigation from "./AppBottomNavigation";

afterEach(cleanup);

describe("app bottom navigation", () => {
  it("keeps a safe-area fixed bar on mobile and an in-flow bar on desktop", () => {
    const onNavigate = vi.fn();
    const view = render(<AppBottomNavigation activeDestination="chart" onNavigate={onNavigate} />);
    const navigation = screen.getByRole("navigation", { name: "Điều hướng chính ứng dụng" });

    expect(screen.getAllByRole("button")).toHaveLength(14);
    expect(screen.getAllByRole("button", { name: "Futures" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Backtest" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Biểu đồ" }).some((button) => button.getAttribute("aria-current") === "location")).toBe(true);
    expect(screen.getByTestId("bottom-navigation-indicator").getAttribute("style")).toContain("translateX(0%)");
    expect(navigation.className).toContain("fixed");
    expect(navigation.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(navigation.className).toContain("md:static");

    fireEvent.click(screen.getAllByRole("button", { name: "Cài đặt" })[0]);
    expect(onNavigate).toHaveBeenCalledWith("settings");

    view.rerender(<AppBottomNavigation activeDestination="settings" onNavigate={onNavigate} />);
    expect(screen.getAllByRole("button", { name: "Cài đặt" }).some((button) => button.getAttribute("aria-current") === "location")).toBe(true);
    expect(screen.getByTestId("bottom-navigation-indicator").getAttribute("style")).toContain("translateX(800%)");
    expect(navigation.classList.contains("ui-bottom-nav-enter")).toBe(true);
  });

  it("groups secondary mobile tools into an on-demand menu", () => {
    const onNavigate = vi.fn();
    render(<AppBottomNavigation activeDestination="chart" onNavigate={onNavigate} />);

    const more = screen.getByRole("button", { name: "Mở thêm công cụ" });
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu", { name: "Công cụ khác" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: "Bộ quét" }));
    expect(onNavigate).toHaveBeenCalledWith("scanner");
    expect(screen.queryByRole("menu", { name: "Công cụ khác" })).toBeNull();
  });
});