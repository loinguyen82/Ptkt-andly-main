// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutomatedAnalysisType } from "@/analysis-settings/automated-analysis-type";
import type { BinanceFuturesContract, BinanceFuturesKline } from "@/api/binanceFutures";
import { createMarketSeriesKey, marketDataStore } from "@/features/market/market-data-store";
import type { EngineInput } from "@/spidertrend-auto-trendline";
import { useTimeframeReactionLevels } from "./useTimeframeReactionLevels";

const api = vi.hoisted(() => ({ fetchFuturesKlines: vi.fn() }));
const analysis = vi.hoisted(() => ({ analyze: vi.fn() }));

type TrendlineDrawingInput = NonNullable<EngineInput["drawingInput"]>;

vi.mock("@/api/binanceFutures", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/api/binanceFutures")>(),
  fetchFuturesKlines: api.fetchFuturesKlines,
}));

vi.mock("./timeframeReactionEngine", async (importOriginal) => ({
  ...await importOriginal<typeof import("./timeframeReactionEngine")>(),
  analyzeTimeframeReactionLevels: analysis.analyze,
}));

const candle: BinanceFuturesKline = {
  openTime: 1,
  closeTime: 2,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
  isClosed: true,
};

const contract = (apiSymbol: string): BinanceFuturesContract => ({
  apiSymbol,
  displaySymbol: apiSymbol,
  pair: apiSymbol,
  baseAsset: apiSymbol.replace("USDT", ""),
  quoteAsset: "USDT",
  marginAsset: "USDT",
  contractType: "PERPETUAL",
  status: "TRADING",
  onboardDate: 0,
  pricePrecision: 2,
  quantityPrecision: 3,
  tickSize: 0.01,
});

afterEach(() => {
  api.fetchFuturesKlines.mockReset();
  analysis.analyze.mockReset();
  marketDataStore.reset();
});

describe("timeframe reaction store integration", () => {
  it("publishes successful timeframes, reports failures, and clears identity on a symbol switch", async () => {
    api.fetchFuturesKlines.mockImplementation((symbol: string, interval: string) => (
      symbol === "BTCUSDT" && interval === "1d"
        ? Promise.reject(new Error("daily unavailable"))
        : Promise.resolve([candle])
    ));
    analysis.analyze.mockImplementation(({ timeframe }: { timeframe: string }) => ({
      long: { price: timeframe.length, score: 70 },
    }));
    const { result, rerender, unmount } = renderHook(
      ({ market }) => useTimeframeReactionLevels(market, "4H", "standard", "WICK"),
      { initialProps: { market: contract("BTCUSDT") } },
    );

    await waitFor(() => expect(result.current.timeframeReactionLoading).toBe(false));
    expect(result.current.timeframeReactionFailed).toEqual(["1D"]);
    expect(Object.keys(result.current.timeframeReactionLevels).sort()).toEqual(["15M", "1H", "4H"]);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(4);

    rerender({ market: contract("ETHUSDT") });
    expect(result.current.timeframeReactionLoading).toBe(true);
    expect(result.current.timeframeReactionLevels).toEqual({});
    await waitFor(() => expect(result.current.timeframeReactionLoading).toBe(false));
    expect(result.current.timeframeReactionFailed).toEqual([]);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(8);
    unmount();
  });

  it("does not re-analyze when only a forming candle changes", async () => {
    api.fetchFuturesKlines.mockResolvedValue([candle]);
    analysis.analyze.mockImplementation(({ timeframe }: { timeframe: string }) => ({
      long: { price: timeframe.length, score: 70 },
    }));
    const { result, unmount } = renderHook(() => useTimeframeReactionLevels(contract("BTCUSDT"), "4H", "standard", "WICK"));

    await waitFor(() => expect(result.current.timeframeReactionLoading).toBe(false));
    const callsBeforeRunning = analysis.analyze.mock.calls.length;

    act(() => {
      marketDataStore.setRunning(createMarketSeriesKey("BTCUSDT", "4h"), {
        ...candle,
        openTime: 3,
        closeTime: 4,
        isClosed: false,
      });
    });

    expect(analysis.analyze).toHaveBeenCalledTimes(callsBeforeRunning);
    unmount();
  });

  it("re-analyzes the same closed timeframe data when Analysis Type changes", async () => {
    api.fetchFuturesKlines.mockResolvedValue([candle]);
    analysis.analyze.mockImplementation(({ timeframe }: { timeframe: string }) => ({
      long: { price: timeframe.length, score: 70 },
    }));
    const { result, rerender, unmount } = renderHook(
      ({ analysisType }: { analysisType: AutomatedAnalysisType }) => useTimeframeReactionLevels(
        contract("BTCUSDT"),
        "4H",
        analysisType,
        "WICK",
      ),
      { initialProps: { analysisType: "standard" as AutomatedAnalysisType } },
    );

    await waitFor(() => expect(result.current.timeframeReactionLoading).toBe(false));
    expect(analysis.analyze).toHaveBeenCalledTimes(4);
    expect(analysis.analyze.mock.calls.every(([request]) => request.analysisType === "standard")).toBe(true);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(4);

    analysis.analyze.mockClear();
    rerender({ analysisType: "enhanced" });

    await waitFor(() => expect(analysis.analyze).toHaveBeenCalledTimes(4));
    expect(analysis.analyze.mock.calls.every(([request]) => request.analysisType === "enhanced")).toBe(true);
    // Sensitivity changes re-run the owner engine against the same closed data;
    // they must not issue redundant Binance history requests.
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(4);
    unmount();
  });

  it("re-analyzes the same closed timeframe data when drawing input changes", async () => {
    api.fetchFuturesKlines.mockResolvedValue([candle]);
    analysis.analyze.mockImplementation(({ timeframe }: { timeframe: string }) => ({
      long: { price: timeframe.length, score: 70 },
    }));
    const { result, rerender, unmount } = renderHook(
      ({ drawingInput }: { drawingInput: TrendlineDrawingInput }) => useTimeframeReactionLevels(
        contract("BTCUSDT"),
        "4H",
        "standard",
        drawingInput,
      ),
      { initialProps: { drawingInput: "WICK" as TrendlineDrawingInput } },
    );

    await waitFor(() => expect(result.current.timeframeReactionLoading).toBe(false));
    expect(analysis.analyze).toHaveBeenCalledTimes(4);
    expect(analysis.analyze.mock.calls.every(([request]) => request.drawingInput === "WICK")).toBe(true);
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(4);

    analysis.analyze.mockClear();
    rerender({ drawingInput: "BODY" });

    await waitFor(() => expect(analysis.analyze).toHaveBeenCalledTimes(4));
    expect(analysis.analyze.mock.calls.every(([request]) => request.drawingInput === "BODY")).toBe(true);
    // Drawing input changes only the trendline owner calculation. Reuse the
    // already-loaded closed candle series rather than refetching Binance.
    expect(api.fetchFuturesKlines).toHaveBeenCalledTimes(4);
    unmount();
  });
});
