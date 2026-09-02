import { describe, expect, it, vi } from "vitest";
import {
  fetchBinanceAggregateTrades,
  parseBinanceAggregateTrades,
} from "./binance-trade-replay";

describe("Binance aggregate trade replay adapter", () => {
  it("parses, sorts and deduplicates valid aggregate trades", () => {
    const parsed = parseBinanceAggregateTrades([
      { a: 2, p: "100.2", q: "0.5", f: 20, l: 21, T: 2_000, m: false },
      { a: 1, p: "100.1", q: "1.5", f: 10, l: 10, T: 1_000, m: true },
      { a: 1, p: "100.3", q: "2", f: 11, l: 12, T: 1_500, m: false },
      { a: 3, p: "bad", q: "1", f: 30, l: 30, T: 3_000, m: true },
    ]);

    expect(parsed).toEqual([
      {
        aggregateTradeId: 1,
        price: 100.3,
        quantity: 2,
        firstTradeId: 11,
        lastTradeId: 12,
        timeMs: 1_500,
        buyerIsMaker: false,
      },
      {
        aggregateTradeId: 2,
        price: 100.2,
        quantity: 0.5,
        firstTradeId: 20,
        lastTradeId: 21,
        timeMs: 2_000,
        buyerIsMaker: false,
      },
    ]);
  });

  it("fetches only the requested narrow USD-M aggTrades window", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { a: 1, p: "100", q: "1", f: 1, l: 1, T: 10_100, m: true },
      { a: 2, p: "101", q: "2", f: 2, l: 3, T: 10_200, m: false },
    ]), { status: 200 }));

    const trades = await fetchBinanceAggregateTrades({
      apiSymbol: "btcusdt",
      startTime: 10_000,
      endTime: 20_000,
      limit: 500,
      fetcher,
      baseUrl: "https://unit.test/fapi/v1/",
    });

    expect(trades.map((trade) => trade.price)).toEqual([100, 101]);
    expect(String(fetcher.mock.calls[0][0])).toBe(
      "https://unit.test/fapi/v1/aggTrades?symbol=BTCUSDT&limit=500&startTime=10000&endTime=20000",
    );
  });

  it("paginates a full window with fromId without mixing cursor and time parameters", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify([
        { a: 1, p: "100", q: "1", f: 1, l: 1, T: 10_100, m: true },
        { a: 2, p: "101", q: "1", f: 2, l: 2, T: 10_200, m: false },
      ]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([
        { a: 3, p: "102", q: "1", f: 3, l: 3, T: 19_900, m: true },
        { a: 4, p: "103", q: "1", f: 4, l: 4, T: 20_100, m: false },
      ]), { status: 200 }));

    const trades = await fetchBinanceAggregateTrades({
      apiSymbol: "BTCUSDT",
      startTime: 10_000,
      endTime: 20_000,
      limit: 2,
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    });

    expect(trades.map((trade) => trade.aggregateTradeId)).toEqual([1, 2, 3]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[0][0])).toBe(
      "https://unit.test/fapi/v1/aggTrades?symbol=BTCUSDT&limit=2&startTime=10000&endTime=20000",
    );
    expect(String(fetcher.mock.calls[1][0])).toBe(
      "https://unit.test/fapi/v1/aggTrades?symbol=BTCUSDT&limit=2&fromId=3",
    );
  });

  it("rejects a one-hour-or-longer query before making a request", async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(fetchBinanceAggregateTrades({
      apiSymbol: "BTCUSDT",
      startTime: 10_000,
      endTime: 10_000 + 3_600_000,
      fetcher,
    })).rejects.toThrow(/Khoảng thời gian aggTrades/i);

    expect(fetcher).not.toHaveBeenCalled();
  });
});
