import type { NewsItemInput } from "./types.ts";

function clean(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu, "$1").replace(/&amp;/gu, "&").replace(/&quot;/gu, '"').replace(/&#39;|&apos;/gu, "'").replace(/&lt;/gu, "<").replace(/&gt;/gu, ">").replace(/\s+/gu, " ").trim();
}

function tag(xml: string, name: string): string | undefined {
  return new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "iu").exec(xml)?.[1].trim();
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function date(value?: string): string | undefined {
  if (!value) return undefined;
  const parsed = new Date(clean(value));
  return Number.isNaN(parsed.valueOf()) ? undefined : parsed.toISOString();
}

export async function parseRss(xml: string): Promise<NewsItemInput[]> {
  const items: NewsItemInput[] = [];
  for (const item of xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/giu) ?? []) {
    const title = clean(tag(item, "title") ?? "");
    const canonical_url = clean(tag(item, "link") ?? "");
    const summary = clean(tag(item, "description") ?? "");
    const external_id = clean(tag(item, "guid") ?? canonical_url);
    if (!title || title.length > 1000 || !/^https:\/\//iu.test(canonical_url) || !external_id || external_id.length > 512) continue;
    const published_at = date(tag(item, "pubDate") ?? tag(item, "published"));
    const content_hash = await sha256(`${canonical_url}\n${title}\n${summary}`);
    items.push({ external_id, canonical_url, title, ...(summary ? { summary } : {}), ...(published_at ? { published_at } : {}), raw: { feed_title: title, feed_summary: summary }, content_hash });
    if (items.length === 200) break;
  }
  return items;
}
