import { describe, expect, it } from "vitest";
import {
  dailyBarsFromFuturesKlines,
  getBinanceDailyPeriodId,
  getNextBinanceDailyRollover,
} from "./binance-daily-adapter";
import type { BinanceFuturesContract, BinanceFuturesKline } from "@/api/binanceFutures";

const DAY_MS = 86_400_000;

const CONTRACT: BinanceFuturesContract = {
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
  tickSize: 0.1,
};

describe("getBinanceDailyPeriodId", () => {
  it("floors a timestamp to the UTC day boundary", () => {
    expect(getBinanceDailyPeriodId(DAY_MS * 3 + 12_345)).toBe(String(DAY_MS * 3));
  });

  it("keeps a boundary timestamp unchanged", () => {
    expect(getBinanceDailyPeriodId(DAY_MS * 5)).toBe(String(DAY_MS * 5));
  });

  it("rejects a non-finite timestamp", () => {
    expect(() => getBinanceDailyPeriodId(Number.NaN)).toThrow("finite");
  });

  it("returns the next UTC boundary even when called exactly at rollover", () => {
    expect(getNextBinanceDailyRollover(DAY_MS * 5 - 1)).toBe(DAY_MS * 5);
    expect(getNextBinanceDailyRollover(DAY_MS * 5)).toBe(DAY_MS * 6);
  });
});

describe("dailyBarsFromFuturesKlines", () => {
  it("maps klines to DailyBar with resolution D and native UTC session", () => {
    const kline: BinanceFuturesKline = {
      openTime: DAY_MS * 2,
      closeTime: DAY_MS * 3 - 1,
      open: 100,
      high: 110,
      low: 95,
      close: 106,
      volume: 5_000,
    };

    const [bar] = dailyBarsFromFuturesKlines(CONTRACT, [kline], DAY_MS * 10);

    expect(bar.resolution).toBe("D");
    expect(bar.symbol).toBe("BTCUSDT");
    expect(bar.periodId).toBe(getBinanceDailyPeriodId(kline.openTime));
    expect(bar.startTimeMs).toBe(kline.openTime);
    expect(bar.sessionMode).toBe("native");
    expect(bar.timezone).toBe("UTC");
    expect(bar.high).toBe(110);
    expect(bar.low).toBe(95);
    expect(bar.close).toBe(106);
  });

  it("marks a bar complete only once its closeTime has passed", () => {
    const closedKline: BinanceFuturesKline = {
      openTime: DAY_MS, closeTime: DAY_MS * 2 - 1, open: 1, high: 2, low: 0, close: 1, volume: 1,
    };
    const openKline: BinanceFuturesKline = {
      openTime: DAY_MS * 2, closeTime: DAY_MS * 3 - 1, open: 1, high: 2, low: 0, close: 1, volume: 1,
    };
    const now = DAY_MS * 2 + 500;

    const [closedBar, openBar] = dailyBarsFromFuturesKlines(
      CONTRACT,
      [closedKline, openKline],
      now,
    );

    expect(closedBar.isComplete).toBe(true);
    expect(openBar.isComplete).toBe(false);
  });

  it("marks the bar complete at its exact provider close timestamp", () => {
    const kline: BinanceFuturesKline = { openTime: DAY_MS, closeTime: DAY_MS * 2 - 1, open: 1, high: 2, low: 0, close: 1, volume: 1 };
    expect(dailyBarsFromFuturesKlines(CONTRACT, [kline], kline.closeTime)[0].isComplete).toBe(true);
  });

  it("does not treat an explicitly forming provider candle as complete", () => {
    const kline: BinanceFuturesKline = {
      openTime: DAY_MS,
      closeTime: DAY_MS * 2 - 1,
      open: 1,
      high: 2,
      low: 0,
      close: 1,
      volume: 1,
      isClosed: false,
    };

    expect(dailyBarsFromFuturesKlines(CONTRACT, [kline], DAY_MS * 3)[0].isComplete).toBe(false);
  });

  it("classifies TRADIFI_PERPETUAL contracts as forex", () => {
    const forexContract: BinanceFuturesContract = {
      ...CONTRACT,
      apiSymbol: "XAUUSDT",
      contractType: "TRADIFI_PERPETUAL",
    };
    const kline: BinanceFuturesKline = {
      openTime: 0, closeTime: DAY_MS - 1, open: 1, high: 2, low: 0, close: 1, volume: 1,
    };

    const [bar] = dailyBarsFromFuturesKlines(forexContract, [kline], DAY_MS * 5);
    expect(bar.assetClass).toBe("forex");
  });
});
