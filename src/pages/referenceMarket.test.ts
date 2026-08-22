import { describe, expect, it } from "vitest";
import { parseBinanceKlineStream, parseBinanceTickerStream } from "./referenceMarket";
import {
  binanceFuturesMarketCombinedStreamUrl,
  binanceFuturesMarketRawStreamUrl,
} from "@/features/market/binance-stream";

describe("Binance live market parsers", () => {
  it("builds only routed USDⓈ-M market stream URLs", () => {
    expect(binanceFuturesMarketRawStreamUrl("BTCUSDT@ticker")).toBe(
      "wss://fstream.binance.com/market/ws/btcusdt@ticker",
    );
    expect(binanceFuturesMarketCombinedStreamUrl(["ETHUSDT@ticker", "btcusdt@kline_4h", "ethusdt@ticker"])).toBe(
      "wss://fstream.binance.com/market/stream?streams=btcusdt@kline_4h/ethusdt@ticker",
    );
    expect(binanceFuturesMarketRawStreamUrl("bad stream")).toBeUndefined();
    expect(binanceFuturesMarketRawStreamUrl("../market@ticker")).toBeUndefined();
    expect(binanceFuturesMarketCombinedStreamUrl([])).toBeUndefined();
  });

  it("accepts a valid combined ticker stream and rejects invalid market ranges", () => {
    const valid = {
      data: { s: "BTCUSDT", c: "101", P: "1.2", h: "105", l: "95", q: "2000" },
    };
    expect(parseBinanceTickerStream("BTCUSDT", valid)).toMatchObject({ lastPrice: 101 });
    expect(parseBinanceTickerStream("BTCUSDT", {
      data: { ...valid.data, h: "90", l: "95" },
    })).toBeNull();
    expect(parseBinanceTickerStream("BTCUSDT", {
      data: { ...valid.data, q: "-1" },
    })).toBeNull();
    expect(parseBinanceTickerStream("BTCUSDT", {
      data: { ...valid.data, c: "106" },
    })).toBeNull();
    for (const invalid of [null, " ", true]) {
      expect(parseBinanceTickerStream("BTCUSDT", {
        data: { ...valid.data, q: invalid },
      })).toBeNull();
    }
  });

  it("rejects malformed websocket candles before they reach analysis engines", () => {
    const hour = 60 * 60_000;
    const openTime = hour * 100;
    const event = {
      k: {
        s: "BTCUSDT", i: "1h", t: openTime, T: openTime + hour - 1,
        o: "100", h: "110", l: "90", c: "105", v: "12", x: true,
      },
    };
    expect(parseBinanceKlineStream("BTCUSDT", "1h", event)).toMatchObject({
      open: 100,
      close: 105,
      isClosed: true,
    });
    expect(parseBinanceKlineStream("BTCUSDT", "1h", {
      k: { ...event.k, h: "99" },
    })).toBeNull();
    expect(parseBinanceKlineStream("BTCUSDT", "1h", {
      k: { ...event.k, v: "-1" },
    })).toBeNull();
    expect(parseBinanceKlineStream("BTCUSDT", "1h", {
      k: { ...event.k, T: 999 },
    })).toBeNull();
    expect(parseBinanceKlineStream("BTCUSDT", "1h", {
      k: { ...event.k, T: event.k.t + 60_000 - 1 },
    })).toBeNull();
    expect(parseBinanceKlineStream("BTCUSDT", "1h", {
      k: { ...event.k, t: event.k.t + 1, T: event.k.T + 1 },
    })).toBeNull();
    for (const invalid of [null, " ", false]) {
      expect(parseBinanceKlineStream("BTCUSDT", "1h", {
        k: { ...event.k, v: invalid },
      })).toBeNull();
    }
    expect(parseBinanceKlineStream("BTCUSDT", "1h", {
      k: { ...event.k, t: 1_000.5 },
    })).toBeNull();
    expect(parseBinanceKlineStream("BTCUSDT", "1h", {
      k: { ...event.k, x: "false" },
    })).toBeNull();
  });
});
