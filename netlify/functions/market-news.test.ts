import { afterEach, describe, expect, it, vi } from "vitest";
import { handler } from "./market-news";

const rss = `<?xml version="1.0"?><rss><channel><item><title>Bitcoin tăng mạnh</title><link>https://example.com/bitcoin</link><description>BTC phục hồi.</description><pubDate>Mon, 17 Aug 2026 10:00:00 GMT</pubDate><source>Example</source></item></channel></rss>`;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Netlify market-news adapter", () => {
  it("delegates unsupported methods to the shared handler", async () => {
    const response = await handler({ httpMethod: "POST", path: "/api/market-news" });

    expect(response.statusCode).toBe(405);
    expect(JSON.parse(response.body)).toEqual({ error: "METHOD_NOT_ALLOWED" });
  });

  it("returns the shared RSS response for GET requests", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(rss, { status: 200 }));
    vi.stubGlobal("fetch", fetcher);

    const response = await handler({ httpMethod: "GET", path: "/api/market-news", body: "" });
    const payload = JSON.parse(response.body) as { articles: Array<{ symbols: string[] }> };

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("public, max-age=45, stale-while-revalidate=120");
    expect(payload.articles).toHaveLength(1);
    expect(payload.articles[0].symbols).toEqual(["BTC"]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
