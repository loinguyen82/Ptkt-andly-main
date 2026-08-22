import { describe, expect, it } from "vitest";
import {
  netlifyEventToRequest,
  netlifyResponseFromWeb,
} from "./netlify-http";

describe("Netlify HTTP adapter", () => {
  it("prefers rawUrl and normalizes method and headers", async () => {
    const request = netlifyEventToRequest({
      rawUrl: "https://example.test/from-raw?symbol=BTCUSDT",
      path: "/ignored",
      rawQuery: "ignored=true",
      httpMethod: " post ",
      headers: {
        "Content-Type": "application/json",
        "X-Ignored": undefined,
      },
      body: '{"ok":true}',
    });

    expect(request.url).toBe("https://example.test/from-raw?symbol=BTCUSDT");
    expect(request.method).toBe("POST");
    expect(request.headers.get("content-type")).toBe("application/json");
    expect(request.headers.has("x-ignored")).toBe(false);
    expect(await request.text()).toBe('{"ok":true}');
  });

  it("builds a fallback URL from path and raw query", () => {
    const request = netlifyEventToRequest(
      {
        path: "/api/items",
        rawQuery: "limit=20&cursor=next",
      },
      { fallbackOrigin: "https://deploy.test" },
    );

    expect(request.url).toBe("https://deploy.test/api/items?limit=20&cursor=next");
    expect(request.method).toBe("GET");
  });

  it.each(["GET", "HEAD"])("omits a supplied body for %s", async (method) => {
    const request = netlifyEventToRequest({
      httpMethod: method,
      body: "must-not-be-forwarded",
    });

    expect(await request.text()).toBe("");
  });

  it("serializes a Web Response without losing status or headers", async () => {
    const result = await netlifyResponseFromWeb(new Response("created", {
      status: 201,
      headers: { "Cache-Control": "public, max-age=45" },
    }));

    expect(result).toEqual({
      statusCode: 201,
      headers: {
        "cache-control": "public, max-age=45",
        "content-type": "text/plain;charset=UTF-8",
      },
      body: "created",
    });
  });

  it("can omit a HEAD body while preserving the Netlify base64 flag", async () => {
    const result = await netlifyResponseFromWeb(new Response("ignored"), {
      omitBody: true,
      includeBase64Flag: true,
    });

    expect(result.body).toBeUndefined();
    expect(result.isBase64Encoded).toBe(false);
  });
});
