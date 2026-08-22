import { describe, expect, it, vi } from "vitest";
import { handleNetlifyProxy } from "./netlify-binance-proxy";

describe("Netlify Binance proxy", () => {
  it("maps redirected Futures requests through the shared proxy", async () => {
    const fetcher = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => new Response('{"symbol":"BTCUSDT"}', {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      }));

    const response = await handleNetlifyProxy(
      {
        rawUrl:
          "https://example.netlify.app/.netlify/functions/binance-futures-api/klines"
          + "?symbol=BTCUSDT&interval=4h&limit=500",
        path: "/.netlify/functions/binance-futures-api/klines",
        httpMethod: "GET",
        headers: {
          Accept: "application/json",
          Authorization: "Bearer private",
          Cookie: "private=1",
        },
        pathParameters: {
          splat: "klines",
        },
      },
      "FUTURES",
      "binance-futures-api",
      fetcher,
    );

    expect(fetcher).toHaveBeenCalledOnce();
    expect(String(fetcher.mock.calls[0][0])).toBe(
      "https://fapi.binance.com/fapi/v1/klines"
      + "?symbol=BTCUSDT&interval=4h&limit=500",
    );
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("application/json");
    expect(response.body).toBe('{"symbol":"BTCUSDT"}');
  });

  it("falls back to parsing the function path when splat is absent", async () => {
    const fetcher = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => new Response("[]"));

    await handleNetlifyProxy(
      {
        rawUrl:
          "https://example.netlify.app/.netlify/functions/binance-api/ticker/24hr",
        path: "/.netlify/functions/binance-api/ticker/24hr",
        httpMethod: "GET",
      },
      "SPOT",
      "binance-api",
      fetcher,
    );

    expect(String(fetcher.mock.calls[0][0])).toBe(
      "https://data-api.binance.vision/api/v3/ticker/24hr",
    );
  });

  it("preserves raw query parameters when the event only has a path", async () => {
    const fetcher = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => new Response("[]"));

    await handleNetlifyProxy(
      {
        path: "/.netlify/functions/binance-api/klines",
        rawQuery: "symbol=BTCUSDT&interval=1h",
        httpMethod: "GET",
      },
      "SPOT",
      "binance-api",
      fetcher,
    );

    expect(String(fetcher.mock.calls[0][0])).toBe(
      "https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=1h",
    );
  });

  it("omits the response body for HEAD while retaining the Netlify flag", async () => {
    const fetcher = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => new Response("should-not-be-returned", { status: 200 }));

    const response = await handleNetlifyProxy(
      {
        rawUrl: "https://example.netlify.app/.netlify/functions/binance-api/ping",
        pathParameters: { splat: "ping" },
        httpMethod: "HEAD",
      },
      "SPOT",
      "binance-api",
      fetcher,
    );

    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: "HEAD" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBeUndefined();
    expect(response.isBase64Encoded).toBe(false);
  });
});
