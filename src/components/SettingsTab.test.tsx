// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import { DEFAULT_ANALYSIS_SOURCE_SETTINGS } from "@/contracts/analysis-source-settings";
import { DEFAULT_PIVOT_SETTINGS } from "@/pivot-engine";
import { DEFAULT_PRESENTATION_SETTINGS } from "@/presentation/presentation-settings";
import { DEFAULT_TRENDLINE_UI_SETTINGS } from "@/trendlineSettings";
import SettingsTab from "./SettingsTab";

const contract: BinanceFuturesContract = {
  apiSymbol: "BTCUSDT",
  displaySymbol: "BTC/USDT",
  pair: "BTCUSDT",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  marginAsset: "USDT",
  contractType: "PERPETUAL",
  status: "TRADING",
  onboardDate: 0,
  pricePrecision: 2,
  quantityPrecision: 3,
  tickSize: 0.01,
};

afterEach(cleanup);

describe("centralized app settings", () => {
  it("keeps chart and engine controls in a dedicated settings surface", () => {
    const onChartModeChange = vi.fn();
    const onPresentationSettingsChange = vi.fn();
    const onAnalysisSourcesChange = vi.fn();
    const onSidekickModelChange = vi.fn();

    render(
      <SettingsTab
        chartMode="simple"
        onChartModeChange={onChartModeChange}
        presentationSettings={DEFAULT_PRESENTATION_SETTINGS}
        onPresentationSettingsChange={onPresentationSettingsChange}
        analysisSources={DEFAULT_ANALYSIS_SOURCE_SETTINGS}
        onAnalysisSourcesChange={onAnalysisSourcesChange}
        autoFibSnapshot={null}
        fibEvaluation={null}
        fibDisplayMode="confluence-only"
        onFibDisplayModeChange={vi.fn()}
        trendlineSettings={DEFAULT_TRENDLINE_UI_SETTINGS}
        onTrendlineSettingsChange={vi.fn()}
        onResetTrendlineSettings={vi.fn()}
        pivotSettings={DEFAULT_PIVOT_SETTINGS}
        onPivotSettingsChange={vi.fn()}
        analysisSnapshot={null}
        contract={contract}
        symbol="BTC/USDT"
        timeframe="4H"
        sidekickProviderKey=""
        onSidekickProviderKeyChange={vi.fn()}
        sidekickModel="kimi-k2.6"
        onSidekickModelChange={onSidekickModelChange}
      />,
    );

    expect(screen.getByRole("heading", { name: "Cài đặt ứng dụng" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Độ chi tiết biểu đồ" })).toBeTruthy();
    expect(screen.getByText("5/5")).toBeTruthy();
    expect(screen.getByText("Kết nối Sidekick")).toBeTruthy();
    expect(screen.getByLabelText("Model Sidekick")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Model Sidekick"), { target: { value: "claude-sonnet-5" } });
    expect(onSidekickModelChange).toHaveBeenCalledWith("claude-sonnet-5");

    fireEvent.click(screen.getByRole("button", { name: "Đầy đủ" }));
    expect(onChartModeChange).toHaveBeenCalledWith("full");

    fireEvent.click(screen.getByRole("button", { name: "MINIMAL" }));
    expect(onPresentationSettingsChange).toHaveBeenCalledWith({ ...DEFAULT_PRESENTATION_SETTINGS, mode: "MINIMAL" });

    fireEvent.click(screen.getByRole("checkbox", { name: "Các mốc theo nhịp giá" }));
    expect(onAnalysisSourcesChange).toHaveBeenCalledWith({ ...DEFAULT_ANALYSIS_SOURCE_SETTINGS, fib: false });
  });
});
