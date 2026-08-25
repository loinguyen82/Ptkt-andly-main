// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import DashboardToolContent from "./DashboardToolContent";
import type { ScannerTabResult } from "@/features/dashboardTabs";
import type { MarketNewsItem } from "@/features/market-news/marketNews";

type ToolProps = ComponentProps<typeof DashboardToolContent>;

const childCalls = vi.hoisted(() => ({
  market: vi.fn(),
  scanner: vi.fn(),
  news: vi.fn(),
  futures: vi.fn(),
  settings: vi.fn(),
}));

vi.mock("@/features/dashboardTabs", () => ({
  MarketTab: (props: { pair: { symbol: string }; rsi: number | null; classifyRsi: (value: number | null) => string; children: ReactNode }) => {
    childCalls.market(props);
    return (
      <section data-testid="market-panel">
        <span>{props.pair.symbol}</span>
        <span data-testid="market-rsi-label">{props.classifyRsi(props.rsi)}</span>
        {props.children}
      </section>
    );
  },
  ScannerTab: (props: { results: ScannerTabResult[]; onScan: () => void; onCancel: () => void; onSelect: (result: ScannerTabResult) => void }) => {
    childCalls.scanner(props);
    return (
      <section data-testid="scanner-panel">
        <button type="button" onClick={props.onScan}>scan</button>
        <button type="button" onClick={props.onCancel}>cancel</button>
        <button type="button" onClick={() => props.onSelect(props.results[0])}>select</button>
      </section>
    );
  },
}));

vi.mock("@/components/IchimokuAnalysisPanel", () => ({
  default: (props: { snapshot: { marker?: string } | null }) => (
    <div data-testid="ichimoku-panel">{props.snapshot?.marker ?? "empty"}</div>
  ),
}));

vi.mock("@/features/market-news/MarketNewsTab", () => ({
  default: (props: { articles: MarketNewsItem[]; onRead: (id: string) => void; onReadAll: () => void; onRefresh: () => void }) => {
    childCalls.news(props);
    const firstArticle = props.articles[0];
    return (
      <section data-testid="news-panel">
        <button type="button" onClick={() => firstArticle && props.onRead(firstArticle.id)}>read</button>
        <button type="button" onClick={props.onReadAll}>read-all</button>
        <button type="button" onClick={props.onRefresh}>refresh</button>
      </section>
    );
  },
}));

vi.mock("@/components/FuturesDemoTab", () => ({
  default: (props: { apiSymbol: string; demo: { resetAccount: () => void }; planPrefill?: unknown }) => {
    childCalls.futures(props);
    return (
      <section data-testid="futures-panel">
        <span>{props.apiSymbol}</span>
        <button type="button" onClick={props.demo.resetAccount}>reset-demo</button>
        <span data-testid="futures-prefill">{props.planPrefill ? "prefilled" : "empty"}</span>
      </section>
    );
  },
}));

vi.mock("@/components/SettingsTab", () => ({
  default: (props: { onChartModeChange: (mode: "simple" | "full") => void; onResetTrendlineSettings: () => void }) => {
    childCalls.settings(props);
    return (
      <section data-testid="settings-panel">
        <button type="button" onClick={() => props.onChartModeChange("full")}>full-chart</button>
        <button type="button" onClick={props.onResetTrendlineSettings}>reset-settings</button>
      </section>
    );
  },
}));

const scannerResult: ScannerTabResult = {
  symbol: "BTC/USDT",
  timeframe: "1H",
  score: 90,
  type: "LONG",
  price: 100,
  distancePercent: 0.2,
  touches: 3,
  confirmedReactions: 2,
};

const newsArticle: MarketNewsItem = {
  id: "news-1",
  title: "Market update",
  summary: "Summary",
  source: "Test feed",
  url: "https://example.test/news-1",
  publishedAt: 1_700_000_000_000,
  symbols: ["BTC"],
  sentiment: "neutral",
};

function makeProps(): ToolProps {
  const classifyRsi = vi.fn(() => "balanced");
  const onScan = vi.fn();
  const onCancel = vi.fn();
  const onSelect = vi.fn();
  const onRead = vi.fn();
  const onReadAll = vi.fn();
  const onRefresh = vi.fn();
  const resetAccount = vi.fn();
  const onChartModeChange = vi.fn();
  const onResetTrendlineSettings = vi.fn();
  const ichimokuSnapshot = { marker: "snapshot-forwarded" } as unknown as ToolProps["market"]["ichimokuSnapshot"];
  const planPrefill = { side: "LONG" };

  return {
    activeTab: "market",
    market: {
      pair: {
        apiSymbol: "BTCUSDT",
        symbol: "BTC/USDT",
        name: "Bitcoin",
        baseAsset: "BTC",
        quoteAsset: "USDT",
        currentPrice: 100,
        buyPrice: 100,
        sellPrice: 101,
        bullish: 60,
        bearish: 40,
        signal: "Long",
      },
      rsi: 55,
      macd: 1,
      classifyRsi,
      ichimokuSnapshot,
    },
    scanner: {
      results: [scannerResult],
      progress: 100,
      running: false,
      onScan,
      onCancel,
      onSelect,
    },
    news: {
      articles: [newsArticle],
      loading: false,
      selectedSymbol: "BTC/USDT",
      unreadCount: 1,
      isRead: vi.fn(() => false),
      onRead,
      onReadAll,
      onRefresh,
    },
    futures: {
      apiSymbol: "BTCUSDT",
      displaySymbol: "BTC/USDT",
      baseAsset: "BTC",
      quoteAsset: "USDT",
      markPrice: 100,
      pricePrecision: 2,
      demo: { resetAccount } as unknown as ToolProps["futures"]["demo"],
      planPrefill: planPrefill as ToolProps["futures"]["planPrefill"],
    },
    settings: {
      onChartModeChange,
      onResetTrendlineSettings,
    } as unknown as ToolProps["settings"],
  };
}

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DashboardToolContent", () => {
  it("defers the secondary Ichimoku panel until the market disclosure is opened", async () => {
    const props = makeProps();

    render(<DashboardToolContent {...props} activeTab="market" />);

    expect(await screen.findByTestId("market-panel")).toBeTruthy();
    expect(screen.queryByTestId("ichimoku-panel")).toBeNull();
    expect(screen.queryByTestId("scanner-panel")).toBeNull();
    expect(screen.getByTestId("market-rsi-label").textContent).toBe("balanced");
    expect(props.market.classifyRsi).toHaveBeenCalledWith(55);
    expect(childCalls.market.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ pair: props.market.pair, rsi: 55 }));

    const summary = screen.getByText("Xu hướng nhiều lớp");
    const details = summary.closest("details");
    expect(details).not.toBeNull();
    if (!details) return;
    details.open = true;
    fireEvent(details, new Event("toggle"));

    expect((await screen.findByTestId("ichimoku-panel")).textContent).toBe("snapshot-forwarded");
  });

  it("mounts Scanner and forwards scan, cancel, and selection callbacks", async () => {
    const props = makeProps();

    render(<DashboardToolContent {...props} activeTab="scanner" />);

    await screen.findByTestId("scanner-panel");
    fireEvent.click(screen.getByRole("button", { name: "scan" }));
    fireEvent.click(screen.getByRole("button", { name: "cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "select" }));

    expect(props.scanner.onScan).toHaveBeenCalledOnce();
    expect(props.scanner.onCancel).toHaveBeenCalledOnce();
    expect(props.scanner.onSelect).toHaveBeenCalledWith(scannerResult);
    expect(screen.queryByTestId("market-panel")).toBeNull();
  });

  it("mounts News and forwards article, read-all, and refresh callbacks", async () => {
    const props = makeProps();

    render(<DashboardToolContent {...props} activeTab="news" />);

    await screen.findByTestId("news-panel");
    fireEvent.click(screen.getByRole("button", { name: "read" }));
    fireEvent.click(screen.getByRole("button", { name: "read-all" }));
    fireEvent.click(screen.getByRole("button", { name: "refresh" }));

    expect(props.news.onRead).toHaveBeenCalledWith("news-1");
    expect(props.news.onReadAll).toHaveBeenCalledOnce();
    expect(props.news.onRefresh).toHaveBeenCalledOnce();
    expect(childCalls.news.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ selectedSymbol: "BTC/USDT" }));
  });

  it("lazy-loads Futures and preserves the demo controller and prefill", async () => {
    const props = makeProps();

    render(<DashboardToolContent {...props} activeTab="futures" />);

    const panel = await screen.findByTestId("futures-panel");
    expect(panel.textContent).toContain("BTCUSDT");
    expect(screen.getByTestId("futures-prefill").textContent).toBe("prefilled");
    fireEvent.click(screen.getByRole("button", { name: "reset-demo" }));

    expect(props.futures.demo.resetAccount).toHaveBeenCalledOnce();
    expect(childCalls.futures.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ demo: props.futures.demo, planPrefill: props.futures.planPrefill }));
  });

  it("lazy-loads Settings and forwards settings callbacks", async () => {
    const props = makeProps();

    render(<DashboardToolContent {...props} activeTab="settings" />);

    await screen.findByTestId("settings-panel");
    fireEvent.click(screen.getByRole("button", { name: "full-chart" }));
    fireEvent.click(screen.getByRole("button", { name: "reset-settings" }));

    expect(props.settings.onChartModeChange).toHaveBeenCalledWith("full");
    expect(props.settings.onResetTrendlineSettings).toHaveBeenCalledOnce();
    expect(childCalls.settings.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ onChartModeChange: props.settings.onChartModeChange }));
  });
});
