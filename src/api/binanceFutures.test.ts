import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchFuturesContracts,
  fetchFuturesKlines,
  fetchHistoricalFuturesKlines,
  fetchFuturesLongShortRatio,
  fetchFuturesOpenInterest,
  fetchFuturesPremiumIndex,
  fetchFuturesRunningKline,
  fetchFuturesTicker,
  fetchFuturesTickers,
  BINANCE_PROXY_FAILURE_COOLDOWN_MS,
  BINANCE_REST_CLOSE_SAFETY_MARGIN_MS,
  parseFuturesKlinePayload,
  parseFuturesExchangeInfo,
  resetBinanceProxyAvailability,
} from "./binanceFutures";

function tickerResponse(symbol: string) {
  return new Response(
    JSON.stringify({
      symbol,
      lastPrice: "100",
      priceChangePercent: "1",
      highPrice: "101",
      lowPrice: "99",
      quoteVolume: "1000",
    }),
    { status: 200 },
  );
}

describe("same-origin proxy fallback", () => {
  beforeEach(() => {
    resetBinanceProxyAvailability();
  });

  it("falls back to Binance directly when the proxy is blocked", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Request blocked", { status: 403 }))
      .mockResolvedValueOnce(tickerResponse("BTCUSDT"));

    const ticker = await fetchFuturesTicker("BTCUSDT", { fetcher });

    expect(ticker.lastPrice).toBe(100);
    const urls = fetcher.mock.calls.map(([url]) => String(url));
    expect(urls[0]).toBe("/binance-futures-api/ticker/24hr?symbol=BTCUSDT");
    expect(urls[1]).toBe("https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=BTCUSDT");
  });

  it("stops retrying the proxy once it has been seen failing", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Request blocked", { status: 403 }))
      .mockImplementation(async () => tickerResponse("BTCUSDT"));

    await fetchFuturesTicker("BTCUSDT", { fetcher });
    await fetchFuturesTicker("BTCUSDT", { fetcher });
    await fetchFuturesTicker("BTCUSDT", { fetcher });

    const proxyCalls = fetcher.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.startsWith("/binance-futures-api"));
    expect(proxyCalls).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("retries the proxy after the temporary fallback cooldown", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000_000);
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response("Request blocked", { status: 403 }))
        .mockResolvedValueOnce(tickerResponse("BTCUSDT"))
        .mockResolvedValueOnce(tickerResponse("BTCUSDT"));

      await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).resolves.toMatchObject({ lastPrice: 100 });
      await vi.advanceTimersByTimeAsync(BINANCE_PROXY_FAILURE_COOLDOWN_MS + 1);
      await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).resolves.toMatchObject({ lastPrice: 100 });

      expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
        "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
        "https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=BTCUSDT",
        "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not fall back or latch the proxy after a rate-limit response", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Too many requests", { status: 429 }))
      .mockResolvedValueOnce(tickerResponse("BTCUSDT"));

    await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).rejects.toThrow(/HTTP 429/i);
    await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).resolves.toMatchObject({ lastPrice: 100 });

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
      "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
    ]);
  });

  it("does not fall back or latch the proxy after malformed JSON", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("{", { status: 200 }))
      .mockResolvedValueOnce(tickerResponse("BTCUSDT"));

    await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).rejects.toThrow();
    await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).resolves.toMatchObject({ lastPrice: 100 });

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
      "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
    ]);
  });

  it("keeps using the proxy while it works", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => tickerResponse("BTCUSDT"));

    await fetchFuturesTicker("BTCUSDT", { fetcher });
    await fetchFuturesTicker("BTCUSDT", { fetcher });

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
      "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
    ]);
  });

  it("parses the all-symbol ticker snapshot and ignores malformed rows", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      {
        symbol: "BTCUSDT",
        lastPrice: "100",
        priceChangePercent: "1",
        highPrice: "101",
        lowPrice: "99",
        quoteVolume: "1000",
      },
      { symbol: "BROKENUSDT", lastPrice: "not-a-number" },
      {
        symbol: "ETHUSDT",
        lastPrice: "200",
        priceChangePercent: "-2",
        highPrice: "205",
        lowPrice: "190",
        quoteVolume: "500",
      },
    ]), { status: 200 }));

    await expect(fetchFuturesTickers({ fetcher })).resolves.toEqual([
      expect.objectContaining({ apiSymbol: "BTCUSDT", quoteVolume: 1_000 }),
      expect.objectContaining({ apiSymbol: "ETHUSDT", quoteVolume: 500 }),
    ]);
    expect(fetcher).toHaveBeenCalledWith("/binance-futures-api/ticker/24hr", expect.any(Object));
  });

  it("does not fall back when the caller aborted the request", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("Aborted", "AbortError"));

    await expect(fetchFuturesTicker("BTCUSDT", { fetcher, signal: controller.signal })).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("recognizes AbortError objects outside browsers and never retries them directly", async () => {
    const abortError = Object.assign(new Error("aborted"), { name: "AbortError" });
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(abortError);

    await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).rejects.toThrow("aborted");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("bounds a stalled request by its configured deadline", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          { once: true },
        );
      }));
      const pending = fetchFuturesTicker("BTCUSDT", {
        fetcher,
        baseUrl: "https://unit.test/fapi/v1",
        timeoutMs: 25,
      });
      const rejection = expect(pending).rejects.toThrow(/quá thời gian chờ/i);

      await vi.advanceTimersByTimeAsync(25);

      await rejection;
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back and latches only after a proxy timeout", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>((input, init) => {
        if (String(input).startsWith("/binance-futures-api")) {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
              { once: true },
            );
          });
        }
        return Promise.resolve(tickerResponse("BTCUSDT"));
      });

      const first = fetchFuturesTicker("BTCUSDT", { fetcher, timeoutMs: 25 });
      await vi.advanceTimersByTimeAsync(25);
      await expect(first).resolves.toMatchObject({ lastPrice: 100 });
      await expect(fetchFuturesTicker("BTCUSDT", { fetcher })).resolves.toMatchObject({ lastPrice: 100 });

      expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
        "/binance-futures-api/ticker/24hr?symbol=BTCUSDT",
        "https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=BTCUSDT",
        "https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=BTCUSDT",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Binance USD-M Futures API", () => {
  it("orders and deduplicates closed klines while reporting rejected rows", () => {
    const now = 10_000;
    const row = (openTime: number, open = "10", high = "12", low = "9", close = "11", closeTime = openTime + 99) => [openTime, open, high, low, close, "1", closeTime];
    const parsed = parseFuturesKlinePayload([
      row(200),
      row(100),
      row(100, "10", "13", "8", "12"),
      row(300, "10", "9", "8", "11"),
      row(400, "10", "12", "9", "11", now + 1),
      ["broken"],
    ], { now, closedOnly: true });

    expect(parsed.klines.map((candle) => candle.openTime)).toEqual([100, 200]);
    expect(parsed.klines[0].high).toBe(13);
    expect(parsed.diagnostics).toEqual({
      inputRows: 6,
      acceptedRows: 2,
      malformedRows: 2,
      openRows: 1,
      duplicateRows: 1,
    });
  });

  it("keeps the REST final row out of official history during the close safety window", () => {
    const now = 10_000;
    const row = (openTime: number, closeTime: number) => [openTime, "10", "12", "9", "11", "1", closeTime];

    const parsed = parseFuturesKlinePayload([
      row(1_000, now - BINANCE_REST_CLOSE_SAFETY_MARGIN_MS - 1),
      row(2_000, now),
    ], { now, closedOnly: true });

    expect(parsed.klines.map((item) => item.openTime)).toEqual([1_000]);
    expect(parsed.diagnostics.openRows).toBe(1);
  });

  it("does not let a client clock just ahead of the exchange promote a forming REST candle", () => {
    const now = 10_000;
    const parsed = parseFuturesKlinePayload([
      [1_000, "10", "12", "9", "11", "1", now - 1],
    ], { now, closedOnly: true });

    expect(parsed.klines).toEqual([]);
    expect(parsed.diagnostics.openRows).toBe(1);
  });

  it("rejects null, blank and fractional timestamp fields instead of coercing them to valid values", () => {
    const parsed = parseFuturesKlinePayload([
      [1_000, "10", "12", "9", "11", null, 1_999],
      [2_000, "10", "12", "9", "11", " ", 2_999],
      [3_000.5, "10", "12", "9", "11", "1", 3_999],
      [4_000, "10", "12", "9", "11", "1", 4_999],
    ], { now: 10_000, closedOnly: true });

    expect(parsed.klines.map((item) => item.openTime)).toEqual([4_000]);
    expect(parsed.diagnostics.malformedRows).toBe(3);
  });

  it("rejects fixed-interval rows with the wrong duration or epoch alignment", () => {
    const minute = 60_000;
    const row = (openTime: number, closeTime: number) => [
      openTime, "10", "12", "9", "11", "1", closeTime,
    ];

    const parsed = parseFuturesKlinePayload([
      row(minute, 2 * minute - 1),
      row(2 * minute, 3 * minute - 2),
      row(3 * minute + 1, 4 * minute),
    ], { now: 1_000_000, closedOnly: true, interval: "1m" });

    expect(parsed.klines.map((item) => item.openTime)).toEqual([minute]);
    expect(parsed.diagnostics.malformedRows).toBe(2);
  });

  it("rejects a non-finite parsing clock", () => {
    expect(() => parseFuturesKlinePayload([], { now: Number.NaN })).toThrow(/thời gian/i);
  });

  it("keeps every unique TRADING perpetual contract without restricting quote assets", () => {
    const result = parseFuturesExchangeInfo({
      symbols: [
        {
          symbol: "ETHUSDC",
          pair: "ETHUSDC",
          baseAsset: "ETH",
          quoteAsset: "USDC",
          marginAsset: "USDC",
          contractType: "PERPETUAL",
          status: "TRADING",
          pricePrecision: 2,
          quantityPrecision: 3,
        },
        {
          symbol: "BTCUSDT",
          pair: "BTCUSDT",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          marginAsset: "USDT",
          contractType: "PERPETUAL",
          status: "TRADING",
          pricePrecision: 1,
          quantityPrecision: 3,
          filters: [{ filterType: "PRICE_FILTER", tickSize: "0.10" }],
        },
        {
          symbol: "XAUUSDT",
          pair: "XAUUSDT",
          baseAsset: "XAU",
          quoteAsset: "USDT",
          marginAsset: "USDT",
          contractType: "TRADIFI_PERPETUAL",
          status: "TRADING",
          pricePrecision: 2,
          quantityPrecision: 3,
        },
        {
          symbol: "BTCUSDT_260925",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          contractType: "CURRENT_QUARTER",
          status: "TRADING",
        },
        {
          symbol: "OLDUSDT",
          baseAsset: "OLD",
          quoteAsset: "USDT",
          contractType: "PERPETUAL",
          status: "SETTLING",
        },
      ],
    });

    expect(result.map((contract) => contract.apiSymbol)).toEqual([
      "BTCUSDT",
      "XAUUSDT",
      "ETHUSDC",
    ]);
    expect(result[1].contractType).toBe("TRADIFI_PERPETUAL");
    expect(result[2].displaySymbol).toBe("ETH/USDC");
    expect(result.find((contract) => contract.apiSymbol === "BTCUSDT")?.tickSize).toBe(0.1);
  });

  it("normalizes unusable exchange precision and always produces a positive finite tick size", () => {
    const [contract] = parseFuturesExchangeInfo({
      symbols: [{
        symbol: "BADUSDT",
        baseAsset: "BAD",
        quoteAsset: "USDT",
        contractType: "PERPETUAL",
        status: "TRADING",
        onboardDate: -1,
        pricePrecision: 10_000,
        quantityPrecision: " ",
        filters: [{ filterType: "PRICE_FILTER", tickSize: "1e-999" }],
      }],
    });

    expect(contract).toMatchObject({
      onboardDate: 0,
      pricePrecision: 8,
      quantityPrecision: 8,
      tickSize: 1e-8,
    });
    expect(Number.isFinite(contract.tickSize)).toBe(true);
    expect(contract.tickSize).toBeGreaterThan(0);
  });

  it("uses the exact raw apiSymbol for exchangeInfo, ticker and kline requests", async () => {
    const intervalMs = 15 * 60_000;
    const closedOpenTime = intervalMs;
    const formingOpenTime = intervalMs * 5_000_000;
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            symbols: [
              {
                symbol: "1000PEPEUSDT",
                pair: "1000PEPEUSDT",
                baseAsset: "1000PEPE",
                quoteAsset: "USDT",
                marginAsset: "USDT",
                contractType: "PERPETUAL",
                status: "TRADING",
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            symbol: "1000PEPEUSDT",
            lastPrice: "0.0123",
            priceChangePercent: "4.2",
            highPrice: "0.013",
            lowPrice: "0.011",
            quoteVolume: "12345",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            [
              closedOpenTime,
              "0.011",
              "0.013",
              "0.010",
              "0.012",
              "1000",
              closedOpenTime + intervalMs - 1,
            ],
            [
              formingOpenTime,
              "0.012",
              "0.014",
              "0.011",
              "0.013",
              "1200",
              formingOpenTime + intervalMs - 1,
            ],
          ]),
          { status: 200 },
        ),
      );

    const options = { fetcher, baseUrl: "https://unit.test/fapi/v1" };
    const contracts = await fetchFuturesContracts(options);
    const ticker = await fetchFuturesTicker(contracts[0].apiSymbol, options);
    const klines = await fetchFuturesKlines(
      contracts[0].apiSymbol,
      "15m",
      100,
      options,
    );

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://unit.test/fapi/v1/exchangeInfo",
      "https://unit.test/fapi/v1/ticker/24hr?symbol=1000PEPEUSDT",
      "https://unit.test/fapi/v1/klines?symbol=1000PEPEUSDT&interval=15m&limit=100",
    ]);
    expect(ticker.lastPrice).toBe(0.0123);
    expect(klines).toHaveLength(1);
  });

  it("returns the currently forming candle without admitting it to closed history", async () => {
    vi.useFakeTimers();
    try {
      const minute = 60_000;
      const openTime = minute * 50_000_000;
      const now = openTime + 30_000;
      vi.setSystemTime(now);
      const closeTime = openTime + minute - 1;
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([[
        openTime,
        "100",
        "102",
        "99",
        "101",
        "12",
        closeTime,
      ]]), { status: 200 }));

      const running = await fetchFuturesRunningKline("BTCUSDT", "1m", {
        fetcher,
        baseUrl: "https://unit.test/fapi/v1",
      });

      expect(running).toMatchObject({
        openTime,
        closeTime,
        close: 101,
        isClosed: false,
      });
      expect(fetcher).toHaveBeenCalledWith(
        "https://unit.test/fapi/v1/klines?symbol=BTCUSDT&interval=1m&limit=1",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("parses live funding, open interest and long/short account metrics", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        symbol: "XAUUSDT",
        markPrice: "4071.14",
        indexPrice: "4069.34",
        lastFundingRate: "0.00008858",
        nextFundingTime: "1785412800000",
        time: "1785401477292",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        symbol: "XAUUSDT",
        openInterest: "75953.120",
        time: "1785401475032",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        symbol: "XAUUSDT",
        longAccount: "0.7627",
        longShortRatio: "3.2141",
        shortAccount: "0.2373",
        timestamp: "1785401100000",
      }]), { status: 200 }));

    const premium = await fetchFuturesPremiumIndex("XAUUSDT", {
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    });
    const openInterest = await fetchFuturesOpenInterest("XAUUSDT", {
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    });
    const ratio = await fetchFuturesLongShortRatio("XAUUSDT", "5m", {
      fetcher,
      baseUrl: "https://unit.test/futures/data",
    });

    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      "https://unit.test/fapi/v1/premiumIndex?symbol=XAUUSDT",
      "https://unit.test/fapi/v1/openInterest?symbol=XAUUSDT",
      "https://unit.test/futures/data/globalLongShortAccountRatio?symbol=XAUUSDT&period=5m&limit=1",
    ]);
    expect(premium.lastFundingRate).toBeCloseTo(0.00008858);
    expect(openInterest.openInterest).toBe(75953.12);
    expect(ratio.longAccount).toBeCloseTo(0.7627);
    expect(ratio.shortAccount).toBeCloseTo(0.2373);
  });

  it("rejects structurally or numerically invalid market metric payloads", async () => {
    const options = { baseUrl: "https://unit.test/fapi/v1" };

    await expect(fetchFuturesTicker("BTCUSDT", {
      ...options,
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(new Response("null", { status: 200 })),
    })).rejects.toThrow(/Ticker BTCUSDT/i);

    await expect(fetchFuturesPremiumIndex("BTCUSDT", {
      ...options,
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
        symbol: "BTCUSDT",
        markPrice: null,
        indexPrice: "100",
        lastFundingRate: "0",
        nextFundingTime: "1",
        time: "1",
      }), { status: 200 })),
    })).rejects.toThrow(/Premium index BTCUSDT/i);

    await expect(fetchFuturesOpenInterest("BTCUSDT", {
      ...options,
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
        symbol: "BTCUSDT",
        openInterest: "-1",
        time: "1",
      }), { status: 200 })),
    })).rejects.toThrow(/Open interest BTCUSDT/i);
  });

  it("rejects a non-empty kline page when every row is malformed", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      [300_000, "10", "12", "9", "11", "1", 359_999],
      ["broken"],
    ]), { status: 200 }));

    await expect(fetchFuturesKlines("BTCUSDT", "5m", 100, {
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    })).rejects.toThrow(/không hợp lệ/i);
  });

  it("rejects non-finite kline limits before issuing a request", async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(fetchFuturesKlines("BTCUSDT", "1m", Number.NaN, {
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    })).rejects.toThrow(/Giới hạn số nến/i);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("paginates, deduplicates and orders historical closed klines", async () => {
    const now = Date.now(); const minute = 60_000; const row = (openTime: number) => [openTime, "10", "12", "9", "11", "1", openTime + minute - 1];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify([row(minute), row(2 * minute)]), { status: 200 })).mockResolvedValueOnce(new Response(JSON.stringify([row(2 * minute), row(3 * minute)]), { status: 200 })).mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    const result = await fetchHistoricalFuturesKlines({ apiSymbol: "BTCUSDT", interval: "1m", startTime: 1, endTime: now - 1, limit: 2, fetcher, baseUrl: "https://unit.test/fapi/v1" });
    expect(result.map((item) => item.openTime)).toEqual([minute, 2 * minute, 3 * minute]); expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("rejects a malformed historical page instead of returning a silent partial result", async () => {
    const now = Date.now();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ code: 0 }), { status: 200 }));

    await expect(fetchHistoricalFuturesKlines({
      apiSymbol: "BTCUSDT",
      interval: "1m",
      startTime: 1,
      endTime: now - 1,
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    })).rejects.toThrow(/lịch sử BTCUSDT/i);
  });

  it("rejects unsafe historical timestamp bounds before issuing a request", async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(fetchHistoricalFuturesKlines({
      apiSymbol: "BTCUSDT",
      interval: "1m",
      startTime: -1,
      endTime: 1,
      fetcher,
      baseUrl: "https://unit.test/fapi/v1",
    })).rejects.toThrow(/Tham số lịch sử/i);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
