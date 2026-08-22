// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import type { CompactAnalysisTabId } from "./analysis-tab-model";
import FourTabAnalysisPanel from "./FourTabAnalysisPanel";

function level(id: string, low: number, high = low): LevelCluster {
  return { id, zone: { low, high }, members: [{ id: `${id}:member`, engineId: "TEST", snapshotId: "engine", zone: { low, high }, strength: 0.8, independenceKey: id, label: id }], independentSourceCount: 1, strengthScore: 0.8 };
}

const checkpoint = level("checkpoint", 100, 101);
const targetX = level("target-x", 110, 111);
const targetY = level("target-y", 120, 121);
const invalidation = level("invalidation", 95, 96);
const snapshot: FourTabAnalysisSnapshot = {
  snapshotId: "four-tab:fixture", symbol: "BTCUSDT", primaryTimeframe: "4H", asOfCloseTime: 1_700_000_000_000, engineSnapshotIds: { TEST: "engine" },
  dataCoverage: { availableTimeframes: ["15M", "4H"], missingTimeframes: ["1D"], label: "MỘT PHẦN" },
  directionStructure: { label: "Xu hướng tăng", direction: "BULLISH", reason: "Cấu trúc tăng được giữ", protectedLevel: { low: 99, high: 100 }, invalidation: { low: 95, high: 96 }, latestEvent: "BOS_CONFIRMED" },
  priceMap: { checkpoint, targetX, targetY, invalidation, obstacleCount: 2 },
  participationLiquidity: { label: "STRONG", reason: "Volume Profile khả dụng", partial: false, poc: { low: 102, high: 103 }, liquidityZones: [{ low: 104, high: 105 }], sweepCount: 1, breakoutQuality: "HIGH" },
  decisionScenario: { state: "CONFIRMED", direction: "BULLISH", confidence: "Khá", trigger: "Nến đóng vượt vùng chờ", targetX, invalidation, branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "route", checkpoint, targetX, invalidation }, { type: "ALTERNATIVE", direction: "BEARISH", reason: "breakdown", checkpoint: invalidation, targetX: checkpoint, invalidation: targetX }] },
};

function Harness(props: Partial<React.ComponentProps<typeof FourTabAnalysisPanel>>) {
  const [activeTab, setActiveTab] = useState<CompactAnalysisTabId>("trend");
  return <FourTabAnalysisPanel activeTab={activeTab} onTabChange={setActiveTab} snapshot={snapshot} timeframe="4H" currentPrice={103} {...props} />;
}

describe("FourTabAnalysisPanel", () => {
  afterEach(cleanup);

  it("renders all four plan views from one atomic snapshot", () => {
    render(<Harness />);
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.getByRole("tabpanel").dataset.analysisTab).toBe("trend");
    expect(screen.getByText("Bias hiện tại")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Mức giá" }));
    expect(screen.getByRole("tabpanel").dataset.analysisTab).toBe("price");
    expect(screen.getByText("Ladder kế hoạch")).toBeTruthy();
    expect(screen.getByText("TP1")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Dòng tiền" }));
    expect(screen.getByText("Sức tham gia")).toBeTruthy();
    expect(screen.getByText("Mạnh")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Kịch bản" }));
    expect(screen.getByText("Kịch bản chính")).toBeTruthy();
    expect(screen.getByLabelText("Tiến trình kịch bản")).toBeTruthy();
  });

  it("explains the market-data timing in plain language", () => {
    render(<Harness />);
    expect(screen.getByText(/Góc nhìn này được cập nhật theo dữ liệu thị trường gần nhất/)).toBeTruthy();
    expect(screen.getByText(/Giá trên biểu đồ là giá đang chạy/)).toBeTruthy();
  });

  it("does not persist an alert until the confirmation button is pressed", async () => {
    const onCreateAlert = vi.fn().mockResolvedValue(undefined);
    render(<Harness activeTab="scenario" onCreateAlert={onCreateAlert} />);

    fireEvent.click(screen.getByRole("button", { name: "Tạo alert" }));
    expect(onCreateAlert).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận lưu alert" }));
    await Promise.resolve();
    expect(onCreateAlert).toHaveBeenCalledTimes(1);
    expect(onCreateAlert.mock.calls[0]?.[0]).toMatchObject({ symbol: "BTCUSDT", timeframe: "4H", trigger: "bar_close" });
  });

  it("prefills Futures only through the explicit action and locks actions without a valid route", () => {
    const onOpenFutures = vi.fn();
    const noRoute: FourTabAnalysisSnapshot = { ...snapshot, decisionScenario: { ...snapshot.decisionScenario, state: "NO_TRADE", direction: "NEUTRAL", branches: [{ type: "NO_TRADE", direction: "NEUTRAL", reason: "wait" }] } };
    const view = render(<Harness activeTab="scenario" onOpenFutures={onOpenFutures} />);
    fireEvent.click(screen.getByRole("button", { name: "Mở Futures Demo" }));
    expect(onOpenFutures).toHaveBeenCalledWith(expect.objectContaining({ side: "LONG", entryPrice: 100.5, stopLoss: 95, takeProfit: 110 }));

    view.rerender(<FourTabAnalysisPanel activeTab="scenario" onTabChange={() => undefined} snapshot={noRoute} timeframe="4H" currentPrice={103} />);
    expect(screen.queryByRole("button", { name: "Tạo alert" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mở Futures Demo" })).toBeNull();
  });

  it("does not invent levels while the atomic snapshot is pending", () => {
    render(<FourTabAnalysisPanel activeTab="price" onTabChange={() => undefined} snapshot={null} timeframe="4H" />);
    expect(screen.getByText("Đang đồng bộ góc nhìn mức giá…")).toBeTruthy();
    expect(screen.queryByText("TP1")).toBeNull();
  });
});
