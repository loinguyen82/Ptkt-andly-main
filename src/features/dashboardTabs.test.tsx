// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ScannerTab, type ScannerTabResult } from "./dashboardTabs";

const result: ScannerTabResult = { symbol: "BTC/USDT", timeframe: "1H", score: 85, type: "LONG", price: 100, distancePercent: 0.2, touches: 3, confirmedReactions: 2 };

afterEach(cleanup);

describe("ScannerTab", () => {
  it("keeps prior results visible while a new scan is running", () => {
    render(<ScannerTab results={[result]} progress={35} running onScan={vi.fn()} onCancel={vi.fn()} onSelect={vi.fn()} />);
    expect(screen.getByText("Đang quét 35% · giữ 1 kết quả trước")).toBeTruthy();
    expect(screen.getByText("BTC/USDT")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("35");
  });

  it("announces cancellation without disguising it as an empty result", () => {
    render(<ScannerTab results={[result]} progress={35} running={false} notice="Đã dừng quét. Kết quả hoàn tất gần nhất vẫn được giữ lại." onScan={vi.fn()} onCancel={vi.fn()} onSelect={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toContain("Đã dừng quét");
    expect(screen.getByText("BTC/USDT")).toBeTruthy();
  });
});
