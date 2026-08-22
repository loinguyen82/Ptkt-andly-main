import { describe, expect, it, vi } from "vitest";
import { fetchSidekickNews, isSidekickNewsQuestion } from "./news";

describe("Sidekick news context", () => {
  it("recognizes Vietnamese news questions and returns bounded RSS facts", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(`
      <rss><channel><item>
        <title><![CDATA[Bitcoin moves after market update - Example News]]></title>
        <link>https://example.test/story</link>
        <source>Example News</source>
        <pubDate>Thu, 14 Aug 2026 09:00:00 GMT</pubDate>
      </item></channel></rss>
    `));

    expect(isSidekickNewsQuestion("Tin tức BTC mới nhất?")).toBe(true);
    await expect(fetchSidekickNews("Tin tức BTC mới nhất?", "BTCUSDT", fetcher)).resolves.toEqual([{
      title: "Bitcoin moves after market update",
      source: "Example News",
      url: "https://example.test/story",
      publishedAt: "Thu, 14 Aug 2026 09:00:00 GMT",
    }]);
  });

  it("does not call a remote feed for non-news analysis questions", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(fetchSidekickNews("Ichimoku M15 đang nói gì?", "BTCUSDT", fetcher)).resolves.toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
