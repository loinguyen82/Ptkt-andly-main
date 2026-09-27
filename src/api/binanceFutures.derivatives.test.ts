import { describe, expect, it, vi } from "vitest";
import {
  fetchFuturesFundingRateHistory,
  fetchFuturesLongShortRatioHistory,
  fetchFuturesOpenInterestHistory,
  fetchFuturesTakerBuySellHistory,
  fetchFuturesTopTraderAccountRatioHistory,
  fetchFuturesTopTraderPositionRatioHistory,
} from "./binanceFutures";

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200 });
}

describe("Binance Futures derivatives history adapters", () => {
  it("parses strictly ordered open-interest history", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([
      { symbol: "BTCUSDT", sumOpenInterest: "100", sumOpenInterestValue: "8400000", timestamp: 1000 },
      { symbol: "BTCUSDT", sumOpenInterest: "110", sumOpenInterestValue: "9300000", timestamp: 2000 },
    ]));

    await expect(fetchFuturesOpenInterestHistory("BTCUSDT", "15m", 2, {
      fetcher,
      baseUrl: "https://unit.test/futures/data",
    })).resolves.toEqual([
      { apiSymbol: "BTCUSDT", sumOpenInterest: 100, sumOpenInterestValue: 8400000, timestamp: 1000 },
      { apiSymbol: "BTCUSDT", sumOpenInterest: 110, sumOpenInterestValue: 9300000, timestamp: 2000 },
    ]);

    expect(fetcher).toHaveBeenCalledWith(
      "https://unit.test/futures/data/openInterestHist?symbol=BTCUSDT&period=15m&limit=2",
      expect.any(Object),
    );
  });

  it("rejects duplicate/out-of-order timestamps instead of sorting provider data silently", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([
      { symbol: "BTCUSDT", sumOpenInterest: "100", sumOpenInterestValue: "1", timestamp: 2000 },
      { symbol: "BTCUSDT", sumOpenInterest: "101", sumOpenInterestValue: "1", timestamp: 1000 },
    ]));

    await expect(fetchFuturesOpenInterestHistory("BTCUSDT", "5m", 2, {
      fetcher,
      baseUrl: "https://unit.test/futures/data",
    })).rejects.toThrow(/thứ tự thời gian/i);
  });

  it("parses global and top-trader positioning histories through separate endpoints", async () => {
    const payload = [
      { symbol: "BTCUSDT", longAccount: "0.55", shortAccount: "0.45", longShortRatio: "1.2222", timestamp: 1000 },
      { symbol: "BTCUSDT", longAccount: "0.56", shortAccount: "0.44", longShortRatio: "1.2727", timestamp: 2000 },
    ];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(payload));
    const options = { fetcher, baseUrl: "https://unit.test/futures/data" };

    await fetchFuturesLongShortRatioHistory("BTCUSDT", "5m", 2, options);
    await fetchFuturesTopTraderAccountRatioHistory("BTCUSDT", "5m", 2, options);
    await fetchFuturesTopTraderPositionRatioHistory("BTCUSDT", "5m", 2, options);

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://unit.test/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=5m&limit=2",
      "https://unit.test/futures/data/topLongShortAccountRatio?symbol=BTCUSDT&period=5m&limit=2",
      "https://unit.test/futures/data/topLongShortPositionRatio?symbol=BTCUSDT&period=5m&limit=2",
    ]);
  });

  it("parses taker buy/sell history without inventing a payload symbol", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([
      { buySellRatio: "1.2", buyVol: "120", sellVol: "100", timestamp: 1000 },
      { buySellRatio: "0.8", buyVol: "80", sellVol: "100", timestamp: 2000 },
    ]));

    await expect(fetchFuturesTakerBuySellHistory("BTCUSDT", "15m", 2, {
      fetcher,
      baseUrl: "https://unit.test/futures/data",
    })).resolves.toEqual([
      { apiSymbol: "BTCUSDT", buySellRatio: 1.2, buyVolume: 120, sellVolume: 100, timestamp: 1000 },
      { apiSymbol: "BTCUSDT", buySellRatio: 0.8, buyVolume: 80, sellVolume: 100, timestamp: 2000 },
    ]);
  });

  it("parses funding history and preserves optional mark price", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([
      { symbol: "BTCUSDT", fundingRate: "-0.0001", fundingTime: 1000 },
      { symbol: "BTCUSDT", fundingRate: "0.0002", fundingTime: 2000, markPrice: "84000.5" },
    ]));

    await expect(fetchFuturesFundingRateHistory("BTCUSDT", 2, {
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    })).resolves.toEqual([
      { apiSymbol: "BTCUSDT", fundingRate: -0.0001, fundingTime: 1000 },
      { apiSymbol: "BTCUSDT", fundingRate: 0.0002, fundingTime: 2000, markPrice: 84000.5 },
    ]);
  });

  it("rejects unsupported periods and oversized requests before fetching", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(fetchFuturesOpenInterestHistory("BTCUSDT", "7m", 10, { fetcher })).rejects.toThrow(/chu kỳ/i);
    await expect(fetchFuturesFundingRateHistory("BTCUSDT", 501, { fetcher })).rejects.toThrow(/giới hạn/i);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
