interface Context { request: Request }
interface NewsArticle { id: string; title: string; summary: string; source: string; url: string; publishedAt: number; symbols: string[]; sentiment: "positive" | "negative" | "neutral" }

const FEED_URLS = [
  "https://news.google.com/rss/search?q=cryptocurrency%20OR%20bitcoin%20OR%20ethereum&hl=vi&gl=VN&ceid=VN:vi",
  "https://cointelegraph.com/rss",
  "https://www.coindesk.com/arc/outboundfeeds/rss/",
] as const;
const symbolPatterns: Array<[string, RegExp]> = [["BTC", /\bbitcoin\b|\bbtc\b/iu], ["ETH", /\bethereum\b|\beth\b/iu], ["SOL", /\bsolana\b|\bsol\b/iu], ["XRP", /\bxrp\b|\bripple\b/iu], ["BNB", /\bbnb\b|\bbinance coin\b/iu]];
const positive = /tăng|phục hồi|bứt phá|lập đỉnh|bullish|surge|gain|rally/iu;
const negative = /giảm|rơi|bán tháo|hack|tấn công|bearish|fall|drop|crash/iu;
const MAX_FEED_BYTES = 1_500_000;

function decode(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, "$1")
    .replace(/&amp;/gu, "&")
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .trim();
}
function field(xml: string, name: string): string { return decode(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "iu").exec(xml)?.[1] ?? ""); }
function textOnly(value: string): string { return decode(value).replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ").trim(); }
function articlesFromRss(xml: string): NewsArticle[] {
  const unique = new Map<string, NewsArticle>();
  for (const match of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/giu)) {
    const item = match[1];
    const title = textOnly(field(item, "title"));
    const url = field(item, "link");
    const publishedAt = Date.parse(field(item, "pubDate") || field(item, "published"));
    if (!title || !/^https:\/\//u.test(url) || !Number.isFinite(publishedAt)) continue;
    const summary = textOnly(field(item, "description"));
    const combined = `${title} ${summary}`;
    const symbols = symbolPatterns.filter(([, pattern]) => pattern.test(combined)).map(([symbol]) => symbol);
    const source = textOnly(field(item, "source")) || "Tin thị trường";
    const sentiment = positive.test(combined) ? "positive" : negative.test(combined) ? "negative" : "neutral";
    if (!unique.has(url)) unique.set(url, { id: `${url}:${publishedAt}`, title, summary: summary || "Mở bài viết để xem nội dung đầy đủ.", source, url, publishedAt, symbols, sentiment });
    if (unique.size >= 30) break;
  }
  return [...unique.values()];
}

async function fetchFeed(feedUrl: string): Promise<NewsArticle[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(feedUrl, { headers: { Accept: "application/rss+xml, application/xml, text/xml" }, signal: controller.signal });
    if (!response.ok) return [];
    const body = await response.arrayBuffer();
    if (body.byteLength > MAX_FEED_BYTES) return [];
    return articlesFromRss(new TextDecoder().decode(body));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function onRequest(context: Context): Promise<Response> {
  if (context.request.method !== "GET") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
  const feeds = await Promise.all(FEED_URLS.map(fetchFeed));
  const unique = new Map<string, NewsArticle>();
  for (const article of feeds.flat()) if (!unique.has(article.url)) unique.set(article.url, article);
  const articles = [...unique.values()].sort((left, right) => right.publishedAt - left.publishedAt).slice(0, 50);
  if (articles.length) return Response.json({ articles }, { headers: { "Cache-Control": "public, max-age=45, stale-while-revalidate=120" } });
  return Response.json({ error: "MARKET_NEWS_UNAVAILABLE" }, { status: 503 });
}
