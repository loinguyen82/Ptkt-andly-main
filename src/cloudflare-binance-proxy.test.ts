import { describe, expect, it, vi } from "vitest";
import { proxyBinanceRequest } from "./cloudflare-binance-proxy";

describe("Cloudflare Binance proxy", () => {
  it("maps Futures paths and preserves the query string", async () => {
    const fetcher = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => new Response('{"symbol":"BTCUSDT"}', {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": "must-not-leak=1",
        },
      }));
    const response = await proxyBinanceRequest(
      new Request(
        "https://example.pages.dev/binance-futures-api/klines"
        + "?symbol=BTCUSDT&interval=4h&limit=500",
        {
          headers: {
            Accept: "application/json",
            Authorization: "Bearer private",
            Cookie: "private=1",
          },
        },
      ),
      ["klines"],
      "FUTURES",
      fetcher,
    );

    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toBe(
      "https://fapi.binance.com/fapi/v1/klines"
      + "?symbol=BTCUSDT&interval=4h&limit=500",
    );
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("Accept")).toBe("application/json");
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    expect(new Headers(init?.headers).has("Cookie")).toBe(false);
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(await response.json()).toEqual({ symbol: "BTCUSDT" });
  });

  it("maps Spot paths to data-api.binance.vision", async () => {
    const fetcher = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => new Response("[]"));
    await proxyBinanceRequest(
      new Request("https://example.pages.dev/binance-api/ticker/24hr"),
      ["ticker", "24hr"],
      "SPOT",
      fetcher,
    );

    expect(String(fetcher.mock.calls[0][0])).toBe(
      "https://data-api.binance.vision/api/v3/ticker/24hr",
    );
  });

  it("rejects write methods without contacting Binance", async () => {
    const fetcher = vi.fn();
    const response = await proxyBinanceRequest(
      new Request("https://example.pages.dev/binance-api/order", {
        method: "POST",
      }),
      ["order"],
      "SPOT",
      fetcher,
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects path traversal before contacting Binance", async () => {
    const fetcher = vi.fn();
    const response = await proxyBinanceRequest(
      new Request("https://example.pages.dev/binance-api/%2E%2E/account"),
      ["..", "account"],
      "SPOT",
      fetcher,
    );

    expect(response.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
