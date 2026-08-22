export interface SidekickNewsItem {
  title: string;
  source: string;
  url: string;
  publishedAt?: string;
}

const MAX_NEWS_ITEMS = 5;
const NEWS_TIMEOUT_MS = 8_000;

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, "$1")
    .replace(/&amp;/gu, "&")
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/\s+/gu, " ")
    .trim();
}

function tag(xml: string, name: string): string | undefined {
  const match = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "iu").exec(xml);
  return match?.[1] ? decodeXml(match[1]) : undefined;
}

function readItems(xml: string): SidekickNewsItem[] {
  const result: SidekickNewsItem[] = [];
  for (const item of xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/giu) ?? []) {
    const rawTitle = tag(item, "title");
    const url = tag(item, "link");
    const rawSource = tag(item, "source");
    if (!rawTitle || !url || !/^https:\/\//iu.test(url)) continue;
    const parts = rawTitle.split(/\s+-\s+/u);
    const inferredSource = parts.length > 1 ? parts.at(-1) : undefined;
    const source = rawSource || inferredSource || "Nguồn tin";
    const title = rawSource && inferredSource === rawSource
      ? parts.slice(0, -1).join(" - ").trim()
      : parts.join(" - ").trim() || rawTitle;
    if (!title || title.length > 300 || source.length > 120) continue;
    result.push({ title, source, url, publishedAt: tag(item, "pubDate") });
    if (result.length >= MAX_NEWS_ITEMS) break;
  }
  return result;
}

export function isSidekickNewsQuestion(question: string): boolean {
  return /(?:tin tức|tin moi|tin mới|news|headline|sự kiện|su kien|cpi|fed|fomc|etf|vĩ mô|vi mo)/iu.test(question);
}

/**
 * Fetches a small public RSS result set server-side. This is deliberately
 * best-effort: a market answer remains useful when a news source is down.
 */
export async function fetchSidekickNews(
  question: string,
  symbol: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<readonly SidekickNewsItem[]> {
  if (!isSidekickNewsQuestion(question)) return [];
  const baseAsset = symbol.replace(/(?:USDT|USDC|BUSD|USD|PERP)$/iu, "").slice(0, 20) || "crypto";
  const query = `${baseAsset} crypto ${question.slice(0, 120)}`;
  const url = `https://news.google.com/rss/search?${new URLSearchParams({ q: query, hl: "vi", gl: "VN", ceid: "VN:vi" }).toString()}`;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => controller.abort(), NEWS_TIMEOUT_MS);
  try {
    const response = await fetcher(url, {
      headers: { Accept: "application/rss+xml, application/xml, text/xml" },
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const xml = await response.text();
    return xml.length <= 1_000_000 ? readItems(xml) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export function formatSidekickNews(items: readonly SidekickNewsItem[]): string {
  if (!items.length) return "Không lấy được nguồn tin mới trong lượt này; phải nói rõ điều đó thay vì suy đoán tin tức.";
  return items.map((item, index) => [
    `${index + 1}. ${item.title}`,
    `Nguồn: ${item.source}`,
    item.publishedAt ? `Thời điểm RSS: ${item.publishedAt}` : "",
    `Liên kết: ${item.url}`,
  ].filter(Boolean).join(" | ")).join("\n");
}
