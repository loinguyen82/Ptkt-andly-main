// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TimeframeSelector from "./TimeframeSelector";

describe("TimeframeSelector data failures", () => {
  it("distinguishes a failed timeframe from a valid empty metric", () => {
    render(<TimeframeSelector selected="4H" onSelect={vi.fn()} failedTimeframes={["4H"]} />);
    expect(screen.getByRole("button", { name: "Khung thời gian 4H. Không tải được các mốc phản ứng." })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("4H");
    expect(screen.getByRole("button", { name: /Khung thời gian 1H\. Mốc Short/ })).toBeTruthy();
  });
});
