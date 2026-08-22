// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { BinanceFuturesContract } from "@/api/binanceFutures";
import type { TradingPair } from "@/data/tradingData";
import TradingHeader from "./TradingHeader";
import { marketFeedStatus } from "@/features/market/market-feed-status";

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

const pair: TradingPair = {
  apiSymbol: "BTCUSDT",
  symbol: "BTC/USDT",
  name: "Bitcoin",
  baseAsset: "BTC",
  quoteAsset: "USDT",
  currentPrice: 65_250.5,
  buyPrice: 64_800,
  sellPrice: 66_200,
  bullish: 61,
  bearish: 39,
  signal: "Long",
};

const ethContract: BinanceFuturesContract = {
  ...contract,
  apiSymbol: "ETHUSDT",
  displaySymbol: "ETH/USDT",
  pair: "ETHUSDT",
  baseAsset: "ETH",
};

const solContract: BinanceFuturesContract = {
  ...contract,
  apiSymbol: "SOLUSDC",
  displaySymbol: "SOL/USDC",
  pair: "SOLUSDC",
  baseAsset: "SOL",
  quoteAsset: "USDC",
  marginAsset: "USDC",
};

function HeaderHarness({ onSelectContract = vi.fn() }: { onSelectContract?: (next: BinanceFuturesContract) => void }) {
  const [selectedContract, setSelectedContract] = useState(contract);
  const [open, setOpen] = useState(false);
  return (
    <TradingHeader
      contracts={[contract, ethContract, solContract]}
      selectedContract={selectedContract}
      selectedPair={pair}
      onSelectContract={(next) => {
        setSelectedContract(next);
        onSelectContract(next);
      }}
      showPairSelector={open}
      onTogglePairSelector={() => setOpen((current) => !current)}
      contractsLoading={false}
      onRetryContracts={vi.fn()}
    />
  );
}

describe("TradingHeader market overview", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps the important Futures information visible in the Binance-style header", () => {
    render(
      <TradingHeader
        contracts={[contract]}
        selectedContract={contract}
        selectedPair={pair}
        onSelectContract={vi.fn()}
        showPairSelector={false}
        onTogglePairSelector={vi.fn()}
        contractsLoading={false}
        onRetryContracts={vi.fn()}
      />,
    );

    expect(screen.getByText("BTCUSDT")).toBeTruthy();
    expect(screen.getByRole("banner").classList.contains("ui-header-motion")).toBe(true);
    expect(screen.getByText("65,250.5").classList.contains("ui-value-update")).toBe(true);
    expect(screen.getByText("PERP")).toBeTruthy();
    expect(screen.getByText("65,250.5")).toBeTruthy();
    expect(screen.getByText("64,800")).toBeTruthy();
    expect(screen.getByText("66,200")).toBeTruthy();
    expect(screen.getByText("61%")).toBeTruthy();
    expect(screen.getByText("39%")).toBeTruthy();
    expect(screen.getByText("Nghiêng mua")).toBeTruthy();
    expect(screen.getByText("Nghiêng bán")).toBeTruthy();
    expect(screen.getByText("Thiên hướng mua")).toBeTruthy();
    expect(screen.getByText("Phân tích, không đặt lệnh", { exact: false })).toBeTruthy();
  });

  it("returns to the chart screen when the app mark is tapped", () => {
    const onOpenChart = vi.fn();
    render(
      <TradingHeader
        contracts={[contract]}
        selectedContract={contract}
        selectedPair={pair}
        onSelectContract={vi.fn()}
        showPairSelector={false}
        onTogglePairSelector={vi.fn()}
        contractsLoading={false}
        onRetryContracts={vi.fn()}
        onOpenChart={onOpenChart}
      />,
    );

    fireEvent.click(screen.getByRole("link", { name: "SpiderTrade - về biểu đồ" }));
    expect(onOpenChart).toHaveBeenCalledOnce();
  });

  it("uses the selected contract's quote asset in the live-price denomination", () => {
    render(
      <TradingHeader
        contracts={[solContract]}
        selectedContract={solContract}
        selectedPair={{ ...pair, apiSymbol: solContract.apiSymbol, symbol: solContract.displaySymbol, quoteAsset: "USDC" }}
        onSelectContract={vi.fn()}
        showPairSelector={false}
        onTogglePairSelector={vi.fn()}
        contractsLoading={false}
        onRetryContracts={vi.fn()}
      />,
    );

    expect(screen.getByText("Giá gần nhất · USDC")).toBeTruthy();
  });

  it("reports websocket, fallback, partial, stale, and failed feeds honestly", () => {
    const now = 100_000;
    expect(marketFeedStatus({ loading: false, socketConnected: true, lastUpdated: now, now })).toEqual({ label: "Trực tiếp", tone: "positive" });
    expect(marketFeedStatus({ loading: false, socketConnected: false, lastUpdated: now, now })).toEqual({ label: "REST dự phòng", tone: "warning" });
    expect(marketFeedStatus({ loading: false, error: "missing candles", socketConnected: true, lastUpdated: now, now })).toEqual({ label: "Dữ liệu một phần", tone: "warning" });
    expect(marketFeedStatus({ loading: false, socketConnected: true, lastUpdated: now - 15_001, now })).toEqual({ label: "Dữ liệu chậm", tone: "negative" });
    expect(marketFeedStatus({ loading: false, error: "offline", socketConnected: false, now })).toEqual({ label: "Mất dữ liệu", tone: "negative" });
  });

  it("controls the real listbox and restores trigger focus when Escape closes it", () => {
    render(<HeaderHarness />);
    const trigger = screen.getByRole("button", { name: /BTCUSDT/ });

    fireEvent.click(trigger);

    const listbox = screen.getByRole("listbox", { name: "Danh sách thị trường" });
    expect(trigger.getAttribute("aria-controls")).toBe(listbox.id);
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Tìm thị trường" }));

    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Tìm thị trường" }), { key: "Escape" });

    expect(screen.queryByRole("listbox", { name: "Danh sách thị trường" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("navigates visible options and selects the active option with Enter", () => {
    const onSelectContract = vi.fn();
    render(<HeaderHarness onSelectContract={onSelectContract} />);
    const trigger = screen.getByRole("button", { name: /BTCUSDT/ });
    fireEvent.click(trigger);
    const search = screen.getByRole("searchbox", { name: "Tìm thị trường" });
    const options = screen.getAllByRole("option");

    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(options[0]);
    fireEvent.keyDown(options[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(options[1]);
    fireEvent.keyDown(options[1], { key: "End" });
    expect(document.activeElement).toBe(options[1]);
    fireEvent.keyDown(options[1], { key: "Home" });
    expect(document.activeElement).toBe(options[0]);
    fireEvent.keyDown(options[0], { key: "ArrowUp" });
    expect(document.activeElement).toBe(options[1]);
    fireEvent.keyDown(options[1], { key: "Enter" });

    expect(onSelectContract).toHaveBeenCalledWith(ethContract);
    expect(screen.queryByRole("listbox", { name: "Danh sách thị trường" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /ETHUSDT/ }));
  });

  it("resets keyboard navigation when the query changes", () => {
    const onSelectContract = vi.fn();
    render(<HeaderHarness onSelectContract={onSelectContract} />);
    fireEvent.click(screen.getByRole("button", { name: /BTCUSDT/ }));
    const search = screen.getByRole("searchbox", { name: "Tìm thị trường" });

    fireEvent.change(search, { target: { value: "ETH" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(search, { key: "Enter" });

    expect(onSelectContract).toHaveBeenCalledWith(ethContract);
  });

  it("resets the active option when the quote filter changes", () => {
    const onSelectContract = vi.fn();
    render(<HeaderHarness onSelectContract={onSelectContract} />);
    fireEvent.click(screen.getByRole("button", { name: /BTCUSDT/ }));
    const search = screen.getByRole("searchbox", { name: "Tìm thị trường" });

    fireEvent.click(screen.getByRole("button", { name: "USDC" }));
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    const visibleOption = screen.getByRole("option");
    expect(document.activeElement).toBe(visibleOption);
    fireEvent.keyDown(visibleOption, { key: "Enter" });

    expect(onSelectContract).toHaveBeenCalledWith(solContract);
  });
});
