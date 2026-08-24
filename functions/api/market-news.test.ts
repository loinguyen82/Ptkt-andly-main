import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "./market-news";

const rss = `<?xml version="1.0"?><rss><channel><item>
  <title>Bitcoin rallies after ETF inflows accelerate</title>
  <link>https://example.test/bitcoin-etf</link>
  <pubDate>Mon, 24 Aug 2026 12:00:00 GMT</pubDate>
  <description>Bitcoin gained as spot ETF inflows increased.</description>
  <source>Example News</source>
</item></channel></rss>`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("market news API", () => {
  it("translates English fallback news into Vietnamese", async () => {
    let providerCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://api.vietapi.tech/v1/chat/completions") {
        providerCalls += 1;
        const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
        const user = JSON.parse(body.messages[1].content) as { articles: Array<{ id: string }> };
        return new Response(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ translations: [{ id: user.articles[0].id, title: "Bitcoin tăng giá khi dòng vốn ETF tăng tốc", summary: "Bitcoin tăng khi dòng vốn vào ETF giao ngay gia tăng." }] }) } }],
        }), { headers: { "Content-Type": "application/json" } });
      }
      return new Response(rss, { headers: { "Content-Type": "application/rss+xml" } });
    }));

    const response = await onRequest({
      env: { VIETAPI_API_KEY: "sk-test" },
      request: new Request("https://app.test/api/market-news"),
    });
    const payload = await response.json() as { articles: Array<{ title: string; summary: string }>; translation: { complete: boolean; completed: number } };

    expect(response.status).toBe(200);
    expect(payload.articles).toHaveLength(1);
    expect(payload.articles[0].title).toBe("Bitcoin tăng giá khi dòng vốn ETF tăng tốc");
    expect(payload.articles[0].summary).toBe("Bitcoin tăng khi dòng vốn vào ETF giao ngay gia tăng.");
    expect(payload.translation).toMatchObject({ complete: true, completed: 1 });
    expect(response.headers.get("X-News-Translation-Complete")).toBe("1");
    expect(providerCalls).toBe(1);
  });

  it("uses the Supabase feed and forwards the selected base symbol", async () => {
    const requests: Array<{ url: string; body?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
      expect(url).toBe("https://project.supabase.co/rest/v1/rpc/get_news_feed");
      return new Response(JSON.stringify([{
        id: "news-vi-1",
        title: "Bitcoin giữ vững vùng giá hiện tại",
        summary: "Thị trường đang chờ thêm dữ liệu vĩ mô.",
        source: "Nguồn thử nghiệm",
        canonical_url: "https://example.test/news-vi-1",
        published_at: "2026-08-24T12:00:00.000Z",
        symbols: ["BTC"],
        sentiment: "NEUTRAL",
      }]), { headers: { "Content-Type": "application/json" } });
    }));

    const response = await onRequest({
      env: { SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test" },
      request: new Request("https://app.test/api/market-news?symbol=BTCUSDT"),
    });
    const payload = await response.json() as { articles: Array<{ title: string }>; translation: { requested: number } };

    expect(response.status).toBe(200);
    expect(payload.articles[0].title).toBe("Bitcoin giữ vững vùng giá hiện tại");
    expect(payload.translation.requested).toBe(0);
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0].body ?? "{}")).toMatchObject({ p_symbol: "BTC", p_limit: 50 });
  });
});
