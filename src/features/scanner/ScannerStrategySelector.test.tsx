// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ScannerStrategySelector from "./ScannerStrategySelector";

const customScript = {
  version: 1 as const,
  id: "scanner-custom-v1",
  name: "Scanner custom",
  mode: "ALL" as const,
  entrySide: "BOTH" as const,
  timeframePolicy: "PRIMARY" as const,
  conditions: [{
    id: "score-80",
    label: "Điểm từ 80",
    fact: "scanner.score",
    operator: "GTE" as const,
    value: 80,
    required: true,
  }],
};

const fourTabScript = {
  version: 1 as const,
  id: "four-tab-custom-v1",
  name: "Four Tab custom",
  mode: "ALL" as const,
  entrySide: "LONG" as const,
  timeframePolicy: "MULTI_TIMEFRAME" as const,
  conditions: [{
    id: "bullish",
    label: "Scenario bullish",
    fact: "scenario.direction",
    operator: "EQ" as const,
    value: "BULLISH",
    required: true,
  }],
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("ScannerStrategySelector", () => {
  it("creates a validated saved V1 script and immediately exposes it to the selector", () => {
    render(<ScannerStrategySelector />);

    fireEvent.click(screen.getByRole("button", { name: /Quản lý script/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tạo mới" }));
    const editor = screen.getByLabelText("Nội dung Strategy Script JSON");
    fireEvent.change(editor, { target: { value: JSON.stringify(customScript, null, 2) } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));

    const select = screen.getByLabelText("Bộ lọc Strategy Script cho Scanner") as HTMLSelectElement;
    expect([...select.options].some((option) => option.value === customScript.id && option.textContent?.includes("Scanner custom"))).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("Đã lưu");
  });

  it("keeps saved Four-Tab fact scripts out of the Scanner selector", () => {
    render(<ScannerStrategySelector />);

    fireEvent.click(screen.getByRole("button", { name: /Quản lý script/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tạo mới" }));
    fireEvent.change(screen.getByLabelText("Nội dung Strategy Script JSON"), { target: { value: JSON.stringify(fourTabScript, null, 2) } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));

    const select = screen.getByLabelText("Bộ lọc Strategy Script cho Scanner") as HTMLSelectElement;
    expect([...select.options].some((option) => option.value === fourTabScript.id)).toBe(false);
    expect(screen.getByRole("status").textContent).toContain("Đã lưu");
  });

  it("exposes built-in MTF Long and Short presets", () => {
    render(<ScannerStrategySelector />);
    const select = screen.getByLabelText("Bộ lọc Strategy Script cho Scanner") as HTMLSelectElement;
    const values = [...select.options].map((option) => option.value);
    expect(values).toContain("scanner-mtf-long-1h-4h-v1");
    expect(values).toContain("scanner-mtf-short-1h-4h-v1");
  });

  it("clones the read-only built-in template without overwriting it", () => {
    render(<ScannerStrategySelector />);
    fireEvent.click(screen.getByRole("button", { name: /Quản lý script/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Nhân bản" })[0]!);

    const select = screen.getByLabelText("Bộ lọc Strategy Script cho Scanner") as HTMLSelectElement;
    const values = [...select.options].map((option) => option.value).filter(Boolean);
    expect(values).toContain("scanner-confirmed-reaction-v1");
    expect(values.some((value) => ![
      "scanner-confirmed-reaction-v1",
      "scanner-mtf-long-1h-4h-v1",
      "scanner-mtf-short-1h-4h-v1",
    ].includes(value))).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("bản sao");
  });

  it("rejects invalid imported JSON and does not add a saved option", () => {
    render(<ScannerStrategySelector />);
    fireEvent.click(screen.getByRole("button", { name: /Quản lý script/ }));
    fireEvent.click(screen.getByRole("button", { name: "Nhập JSON" }));
    fireEvent.change(screen.getByLabelText("Nội dung Strategy Script JSON"), { target: { value: "{broken" } });
    fireEvent.click(screen.getByRole("button", { name: "Nhập" }));

    expect(screen.getByRole("alert").textContent).toContain("JSON không hợp lệ");
    const select = screen.getByLabelText("Bộ lọc Strategy Script cho Scanner") as HTMLSelectElement;
    expect([...select.options].filter((option) => option.value)).toHaveLength(3);
  });
});