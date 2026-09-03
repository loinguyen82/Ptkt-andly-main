// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FourTabAnalysisSnapshot, LevelCluster } from "@/integration/four-tab-snapshot-v2";
import { liveMarketStore } from "@/features/market/live-market-store";
import VisibleFourTabAnalysisPanel from "./VisibleFourTabAnalysisPanel";

let intersectionCallback: IntersectionObserverCallback | undefined;
const disconnect = vi.fn();
const observe = vi.fn();

class TestIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "200px 0px";
  readonly thresholds = [0];
  constructor(callback: IntersectionObserverCallback) {
    intersectionCallback = callback;
  }
  disconnect = disconnect;
  observe = observe;
  takeRecords = () => [];
  unobserve = vi.fn();
}

vi.mock("./FourTabAnalysisPanel", () => ({
  default: ({ currentPrice }: { currentPrice?: number }) => (
    <div data-testid="four-tab-panel">{currentPrice ?? "none"}</div>
  ),
}));

function level(id: string, low: number, high = low): LevelCluster {
  return {
    id,
    zone: { low, high },
    members: [{ id: `${id}:member`, engineId: "TEST", snapshotId: "engine", zone: { low, high }, strength: 0.8, independenceKey: id, label: id }],
    independentSourceCount: 1,
    strengthScore: 0.8,
  };
}

const checkpoint = level("checkpoint", 100, 101);
const targetX = level("target-x", 110, 111);
const invalidation = level("invalidation", 95, 96);
const snapshot: FourTabAnalysisSnapshot = {
  snapshotId: "four-tab:fixture",
  symbol: "BTCUSDT",
  primaryTimeframe: "4H",
  asOfCloseTime: 1_700_000_000_000,
  engineSnapshotIds: { TEST: "engine" },
  dataCoverage: { availableTimeframes: ["15M", "4H"], missingTimeframes: ["1D"], label: "MỘT PHẦN" },
  directionStructure: { label: "Xu hướng tăng", direction: "BULLISH", reason: "Cấu trúc tăng được giữ" },
  priceMap: { checkpoint, targetX, invalidation, obstacleCount: 0 },
  participationLiquidity: { label: "STRONG", reason: "Volume Profile khả dụng", partial: false },
  decisionScenario: {
    state: "CONFIRMED",
    direction: "BULLISH",
    confidence: "Khá",
    targetX,
    invalidation,
    branches: [{ type: "PRIMARY", direction: "BULLISH", reason: "route", checkpoint, targetX, invalidation }],
  },
};

function props() {
  return {
    activeTab: "trend" as const,
    onTabChange: vi.fn(),
    snapshot: null,
    timeframe: "4H",
  };
}

beforeEach(() => {
  intersectionCallback = undefined;
  disconnect.mockReset();
  observe.mockReset();
  liveMarketStore.reset();
  vi.stubGlobal("IntersectionObserver", TestIntersectionObserver);
});

afterEach(() => {
  cleanup();
  liveMarketStore.reset();
  vi.unstubAllGlobals();
});

describe("VisibleFourTabAnalysisPanel", () => {
  it("does not mount the analysis chunk until its host becomes visible", async () => {
    render(<VisibleFourTabAnalysisPanel {...props()} />);

    expect(screen.queryByTestId("four-tab-panel")).toBeNull();
    expect(observe).toHaveBeenCalledOnce();
    expect(intersectionCallback).toBeTypeOf("function");

    await act(async () => {
      intersectionCallback?.([
        { isIntersecting: false } as IntersectionObserverEntry,
      ], {} as IntersectionObserver);
    });
    expect(screen.queryByTestId("four-tab-panel")).toBeNull();
    expect(disconnect).not.toHaveBeenCalled();

    await act(async () => {
      intersectionCallback?.([
        { isIntersecting: true } as IntersectionObserverEntry,
      ], {} as IntersectionObserver);
    });

    expect(await screen.findByTestId("four-tab-panel")).toBeTruthy();
    expect(disconnect).toHaveBeenCalled();
  });

  it("fails open when IntersectionObserver is unavailable", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);

    render(<VisibleFourTabAnalysisPanel {...props()} />);

    expect(await screen.findByTestId("four-tab-panel")).toBeTruthy();
    expect(observe).not.toHaveBeenCalled();
  });

  it("keeps live-price subscription behind the visibility gate and updates the loaded plan price", async () => {
    render(
      <VisibleFourTabAnalysisPanel
        activeTab="price"
        onTabChange={vi.fn()}
        snapshot={snapshot}
        timeframe="4H"
        currentPrice={100}
      />,
    );

    act(() => {
      liveMarketStore.publishTicker({
        apiSymbol: "BTCUSDT",
        lastPrice: 101,
        priceChangePercent: 1,
        highPrice: 102,
        lowPrice: 99,
        quoteVolume: 10,
      }, 10);
    });
    expect(screen.queryByTestId("four-tab-panel")).toBeNull();

    await act(async () => {
      intersectionCallback?.([
        { isIntersecting: true } as IntersectionObserverEntry,
      ], {} as IntersectionObserver);
    });
    expect(await screen.findByTestId("four-tab-panel")).toHaveTextContent("101");

    act(() => {
      liveMarketStore.publishTicker({
        apiSymbol: "BTCUSDT",
        lastPrice: 102,
        priceChangePercent: 2,
        highPrice: 103,
        lowPrice: 99,
        quoteVolume: 11,
      }, 20);
    });
    expect(screen.getByTestId("four-tab-panel")).toHaveTextContent("102");
  });
});
