// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DEFAULT_TRENDLINE_UI_SETTINGS } from "@/trendlineSettings";
import TrendlineSettingsPanel from "./TrendlineSettingsPanel";

afterEach(cleanup);

describe("TrendlineSettingsPanel", () => {
  it("exposes the quality universe and near-touch threshold that affect rendering", () => {
    const onChange = vi.fn();
    render(<TrendlineSettingsPanel settings={DEFAULT_TRENDLINE_UI_SETTINGS} onChange={onChange} onReset={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Nhóm chất lượng"), { target: { value: "ALL" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ qualityMode: "ALL" }));
    fireEvent.change(screen.getByLabelText(/Báo giá đến gần/), { target: { value: "0.4" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ nearTouchAtrFactor: 0.4 }));
  });

  it("clamps numeric settings before they reach the live chart", () => {
    const onChange = vi.fn();
    render(<TrendlineSettingsPanel settings={DEFAULT_TRENDLINE_UI_SETTINGS} onChange={onChange} onReset={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Số đường hiển thị"), { target: { value: "99" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ primaryLineCount: 8 }));
  });
});
