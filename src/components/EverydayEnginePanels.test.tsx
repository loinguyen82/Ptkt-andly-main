// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { AutoFibSnapshot } from "@/auto-fib";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS } from "@/contracts/analysis-source-settings";
import { DEFAULT_PIVOT_SETTINGS } from "@/pivot-engine";
import { DEFAULT_TRENDLINE_UI_SETTINGS } from "@/trendlineSettings";
import { IchimokuRuleEngine } from "@/spidertrend-ichimoku/engine";
import type { Candle as IchimokuCandle } from "@/spidertrend-ichimoku/types";
import AnalysisSourceSettingsPanel from "./AnalysisSourceSettingsPanel";
import AutoFibSettingsPanel from "./AutoFibSettingsPanel";
import PivotSettingsPanel from "./PivotSettingsPanel";
import TrendlineSettingsPanel from "./TrendlineSettingsPanel";
import IchimokuAnalysisPanel from "./IchimokuAnalysisPanel";
import { MarketTab, ScannerTab } from "@/features/dashboardTabs";

const fibSnapshot: AutoFibSnapshot = {
  snapshotId: "fib-snapshot",
  anchorVersion: 3,
  symbol: "BTCUSDT",
  timeframe: "1H",
  profile: { analysisType: "standard", profileVersion: "2" },
  input: "wick",
  orientation: "movement-direction",
  direction: "bullish",
  start: { index: 1, time: 1, price: 100, kind: "low", confirmedAtIndex: 1 },
  end: { index: 8, time: 8, price: 120, kind: "high", confirmedAtIndex: 8 },
  levels: [],
  calculatedAt: 9,
  sourceBarCutoffIndex: 8,
  completionPolicyId: "next-opposite-structural-point",
};

const trendCandles = (count: number): IchimokuCandle[] => Array.from({ length: count }, (_, index) => {
  const open = 100 + index * 0.5;
  return {
    symbol: "BTCUSDT",
    timeframe: "1H",
    openTime: index * 3_600_000,
    closeTime: (index + 1) * 3_600_000 - 1,
    open,
    high: open + 1,
    low: open - 0.5,
    close: open + 0.75,
    volume: 10 + index,
    isClosed: true,
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("plain-language engine controls", () => {
  it("shows the price-swing panel without anchor letters or debug vocabulary", () => {
    const { container } = render(
      <AutoFibSettingsPanel snapshot={fibSnapshot} evaluation={null} displayMode="confluence-only" onDisplayModeChange={vi.fn()} />,
    );
    expect(screen.getByText("Các mốc theo nhịp giá")).toBeTruthy();
    expect(container.textContent).toContain("Từ 100 đến 120");
    expect(container.textContent).not.toMatch(/Auto Fib|Raw debug|Qualified|\bA\s+100|\bB\s+120/);
  });

  it("keeps engine versions internal and exposes human controls for trend lines", () => {
    const { container } = render(
      <TrendlineSettingsPanel settings={DEFAULT_TRENDLINE_UI_SETTINGS} onChange={vi.fn()} onReset={vi.fn()} />,
    );
    expect(screen.getByText("Đường xu hướng")).toBeTruthy();
    expect(screen.getByText("Theo bóng nến")).toBeTruthy();
    expect(container.textContent).not.toMatch(/Engine|Legacy|Spec V2|Wick|Body/);
  });

  it("uses descriptive daily price levels instead of R/S codes", () => {
    const { container } = render(<PivotSettingsPanel settings={DEFAULT_PIVOT_SETTINGS} onChange={vi.fn()} />);
    expect(screen.getByText("Mốc cân bằng")).toBeTruthy();
    expect(screen.getByText("Kháng cự gần")).toBeTruthy();
    expect(screen.getByText("Hỗ trợ gần")).toBeTruthy();
    expect(container.textContent).not.toMatch(/Pivot Points|\bR[123]\b|\bS[123]\b|Enable/);
  });

  it("explains source switches without indicator brand names", () => {
    const { container } = render(
      <AnalysisSourceSettingsPanel value={DEFAULT_ANALYSIS_SOURCE_SETTINGS} onChange={vi.fn()} />,
    );
    expect(screen.getByText("Dữ liệu dùng để đánh giá")).toBeTruthy();
    expect(container.textContent).toContain("Các mốc theo nhịp giá");
    expect(container.textContent).not.toMatch(/Trendline|\bFib\b|\bPivot\b|Ichimoku|\bVolume\b|four-tab|layer chart/i);
  });

  it("renders the multi-layer trend explanation without formula vocabulary", () => {
    const snapshot = new IchimokuRuleEngine().analyze({ candles: trendCandles(130), tickSize: 0.1, generatedAt: 1 });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { container } = render(<IchimokuAnalysisPanel snapshot={snapshot} />);

    expect(screen.getByText(/GÓC NHÌN XU HƯỚNG/)).toBeTruthy();
    expect(screen.getByText("HƯỚNG GIÁ")).toBeTruthy();
    expect(screen.getByText("ĐỘ RÕ")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Phân tích xu hướng nhiều lớp" }).classList.contains("engine-update-frame")).toBe(true);
    expect(container.querySelectorAll(".ui-stagger-item").length).toBeGreaterThanOrEqual(3);
    expect(consoleError.mock.calls.flat().join(" ")).not.toContain("same key");
    expect(container.textContent).not.toMatch(/Ichimoku|Tenkan|Kijun|Kumo|Chikou|Target [XYZ]|checkpoint|\bATR\b|confidence|vô hiệu|hợp lưu/i);
  });

  it("describes market figures and scanner results without indicator codes", () => {
    const market = render(
      <MarketTab
        pair={{ symbol: "BTC/USDT" } as never}
        rsi={55}
        macd={1}
        recentVolume={20}
        averageVolume={10}
        premium={{ lastFundingRate: 0.0001 }}
        ratio={{ longAccount: 0.6 }}
        openInterest={{ openInterest: 1_000 }}
        ticker={{ quoteVolume: 2_000 }}
        classifyRsi={() => "Đang cân bằng"}
      >
        <span>Nội dung</span>
      </MarketTab>,
    );
    expect(market.container.textContent).toContain("Sức mua/bán");
    expect(market.container.textContent).toContain("Phí giữ lệnh");
    expect(market.container.textContent).not.toMatch(/RSI|MACD|Funding|Open interest|Tài khoản Long|Vol 24h/);

    cleanup();
    const scanner = render(
      <ScannerTab
        results={[{ symbol: "BTCUSDT", timeframe: "1H", score: 82, type: "LONG", price: 100, distancePercent: 0.18, touches: 4, confirmedReactions: 2 }]}
        progress={0}
        running={false}
        onScan={vi.fn()}
        onCancel={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    expect(scanner.container.textContent).toContain("LONG");
    expect(scanner.container.textContent).toContain("Cách giá 0.18%");
    expect(scanner.container.textContent).toContain("2 phản ứng · 4 chạm · Rất rõ");
    expect(scanner.container.textContent).not.toMatch(/82%/);
  });
});
