// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import {
  FALLBACK_FUTURES_PAIRS,
  loadFuturesUniverse,
  parseFuturesExchangeInfo,
} from "./futures-universe";

describe("Binance Futures universe", () => {
  it("keeps every active perpetual contract and orders featured pairs first", () => {
    const pairs = parseFuturesExchangeInfo({
      symbols: [
        {
          symbol: "ZETAUSDC",
          baseAsset: "ZETA",
          quoteAsset: "USDC",
          status: "TRADING",
          contractType: "PERPETUAL",
        },
        {
          symbol: "BTCUSDT",
          baseAsset: "BTC",
          quoteAsset: "USDT",
          status: "TRADING",
          contractType: "PERPETUAL",
        },
        {
          symbol: "OLDUSDT",
          baseAsset: "OLD",
          quoteAsset: "USDT",
          status: "CLOSE",
          contractType: "PERPETUAL",
        },
        {
          symbol: "ETHUSDT_260925",
          baseAsset: "ETH",
          quoteAsset: "USDT",
          status: "TRADING",
          contractType: "CURRENT_QUARTER",
        },
        {
          symbol: "TSLAUSDT",
          baseAsset: "TSLA",
          quoteAsset: "USDT",
          status: "TRADING",
          contractType: "TRADIFI_PERPETUAL",
        },
      ],
    });

    expect(pairs.map((pair) => pair.symbol)).toEqual([
      "BTCUSDT",
      "TSLAUSDT",
      "ZETAUSDC",
    ]);
    expect(pairs[1].category).toBe("commodity");
    expect(pairs[2].short).toBe("ZETA/USDC");
  });

  it("uses a stable fallback when exchangeInfo is unavailable", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("unavailable", {
      status: 503,
    }));

    const result = await loadFuturesUniverse(fetcher);

    expect(result.source).toBe("FALLBACK");
    expect(result.pairs).toEqual(FALLBACK_FUTURES_PAIRS);
    expect(result.pairs[0].symbol).toBe("BTCUSDT");
    expect(
      result.pairs.find((pair) => pair.symbol === "XAUUSDT")?.category,
    ).toBe("commodity");
  });
});
