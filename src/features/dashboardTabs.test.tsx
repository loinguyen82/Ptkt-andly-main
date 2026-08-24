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

  it("surfaces deterministic Strategy Script provenance on evaluated results", () => {
    const evaluated: ScannerTabResult = {
      ...result,
      strategyEvaluation: {
        scriptId: "scanner-reaction-v1",
        scriptHash: "1234567890abcdef",
        evaluationId: "fedcba0987654321",
        score: 0.8,
        coverage: 1,
        context: {
          candleCutoff: Date.UTC(2026, 7, 24, 1, 0, 0),
          snapshotIds: ["trendline:BTCUSDT:1H:123"],
        },
      },
    };

    render(<ScannerTab results={[evaluated]} progress={100} running={false} onScan={vi.fn()} onCancel={vi.fn()} onSelect={vi.fn()} />);

    const provenance = screen.getByLabelText("Strategy provenance scanner-reaction-v1");
    expect(provenance.textContent).toContain("scanner-reaction-v1");
    expect(provenance.textContent).toContain("đạt 80%");
    expect(provenance.textContent).toContain("dữ liệu 100%");
    expect(provenance.textContent).toContain("script 12345678…");
    expect(provenance.textContent).toContain("eval fedcba09…");
    expect(provenance.textContent).toContain("cutoff 2026-08-24T01:00:00Z");
    expect(provenance.getAttribute("title")).toContain("trendline:BTCUSDT:1H:123");
  });
});
