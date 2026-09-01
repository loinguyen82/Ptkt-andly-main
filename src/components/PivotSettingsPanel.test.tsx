// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DEFAULT_PIVOT_SETTINGS } from "@/pivot-engine";
import PivotSettingsPanel from "./PivotSettingsPanel";

afterEach(cleanup);

describe("PivotSettingsPanel", () => {
  it("exposes all five Pivot methods and applies the selection", () => {
    const onChange = vi.fn();
    render(<PivotSettingsPanel settings={DEFAULT_PIVOT_SETTINGS} onChange={onChange} />);

    const method = screen.getByLabelText("Phương pháp Pivot") as HTMLSelectElement;
    expect([...method.options].map((option) => option.value)).toEqual([
      "classic",
      "fibonacci",
      "woodie",
      "camarilla",
      "demark",
    ]);

    fireEvent.change(method, { target: { value: "demark" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ method: "demark" }));
  });

  it("disables outer rails that DeMark does not define", () => {
    render(<PivotSettingsPanel settings={{ ...DEFAULT_PIVOT_SETTINGS, method: "demark" }} onChange={vi.fn()} />);
    expect(screen.getByLabelText("Màu Kháng cự tiếp theo")).toBeDisabled();
    expect(screen.getByLabelText("Màu Hỗ trợ tiếp theo")).toBeDisabled();
    expect(screen.getByText("Kháng cự gần").closest("label")?.querySelector("input[type=checkbox]")).not.toBeDisabled();
  });

  it("makes R4/S4 available for Camarilla", () => {
    render(<PivotSettingsPanel settings={{ ...DEFAULT_PIVOT_SETTINGS, method: "camarilla" }} onChange={vi.fn()} />);
    expect(screen.getByLabelText("Màu Kháng cự cực xa")).not.toBeDisabled();
    expect(screen.getByLabelText("Màu Hỗ trợ cực xa")).not.toBeDisabled();
  });
});
