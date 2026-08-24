interface MarketNewsEnv {
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  VIETAPI_API_KEY?: string;
  NEWS_TRANSLATION_MODEL?: string;
}
interface Context { request: Request; env: MarketNewsEnv }
interface NewsArticle { id: string; title: string; summary: string; source: string; url: string; publishedAt: number; symbols: string[]; sentiment: "positive" | "negative" | "neutral" }
interface SupabaseNewsRow { id?: unknown; title?: unknown; summary?: unknown; source?: unknown; canonical_url?: unknown; published_at?: unknown; symbols?: unknown; sentiment?: unknown }
interface TranslationItem { id: string; title: string; summary: string }

const FEED_URLS = [
  "https://news.google.com/rss/search?q=cryptocurrency%20OR%20bitcoin%20OR%20ethereum&hl=vi&gl=VN&ceid=VN:vi",
  "https://cointelegraph.com/rss",
  "https://www.coindesk.com/arc/outboundfeeds/rss/",
] as const;
const symbolPatterns: Array<[string, RegExp]> = [["BTC", /\bbitcoin\b|\bbtc\b/iu], ["ETH", /\bethereum\b|\beth\b/iu], ["SOL", /\bsolana\b|\bsol\b/iu], ["XRP", /\bxrp\b|\bripple\b/iu], ["BNB", /\bbnb\b|\bbinance coin\b/iu]];
const positive = /tăng|phục hồi|bứt phá|lập đỉnh|bullish|surge|gain|rally/iu;
const negative = /giảm|rơi|bán tháo|hack|tấn công|bearish|fall|drop|crash/iu;
const vietnameseMarks = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/iu;
const vietnamesePhrases = [" thị trường ", " tiền mã hóa ", " tiền điện tử ", " của ", " và ", " trong ", " khi ", " giá ", " tăng ", " giảm ", " nhà đầu tư ", " giao dịch "] as const;
const MAX_FEED_BYTES = 1_500_000;
const MAX_JSON_BYTES = 2_000_000;
const MAX_AI_RESPONSE_BYTES = 1_000_000;
const TRANSLATION_TIMEOUT_MS = 18_000;
const VIETAPI_URL = "https://api.vietapi.tech/v1/chat/completions";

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
function normalizeSymbol(value: string | null | undefined): string | undefined {
  const normalized = value?.trim().toUpperCase().replace(/(?:USDT|USDC|BUSD|USD|PERP)$/u, "") ?? "";
  return /^[A-Z0-9]{2,20}$/u.test(normalized) ? normalized : undefined;
}
function fallbackSentiment(value: unknown): NewsArticle["sentiment"] {
  if (value === "positive" || value === "negative" || value === "neutral") return value;
  if (value === "BULLISH") return "positive";
  if (value === "BEARISH") return "negative";
  return "neutral";
}
function looksVietnamese(value: string): boolean {
  if (vietnameseMarks.test(value)) return true;
  const normalized = ` ${value.toLocaleLowerCase("vi").replace(/\s+/gu, " ")} `;
  return vietnamesePhrases.some((phrase) => normalized.includes(phrase));
}

async function boundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new Error("RESPONSE_TOO_LARGE");
  const body = await response.arrayBuffer();
  if (body.byteLength > maxBytes) throw new Error("RESPONSE_TOO_LARGE");
  return JSON.parse(new TextDecoder().decode(body));
}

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

function supabaseConfig(env: MarketNewsEnv): { url: string; key: string } | undefined {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/u.test(url) || !key) return undefined;
  return { url, key };
}

async function fetchSupabaseNews(env: MarketNewsEnv, symbol?: string): Promise<NewsArticle[]> {
  const config = supabaseConfig(env);
  if (!config) return [];
  try {
    const response = await fetch(`${config.url}/rest/v1/rpc/get_news_feed`, {
      method: "POST",
      headers: { apikey: config.key, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ p_symbol: symbol ?? null, p_limit: 50, p_before: null }),
    });
    if (!response.ok) return [];
    const payload = await boundedJson(response, MAX_JSON_BYTES);
    if (!Array.isArray(payload)) return [];
    const articles: NewsArticle[] = [];
    for (const raw of payload) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as SupabaseNewsRow;
      const id = typeof row.id === "string" ? row.id : "";
      const title = typeof row.title === "string" ? row.title.trim() : "";
      const url = typeof row.canonical_url === "string" ? row.canonical_url : "";
      const publishedAt = typeof row.published_at === "string" ? Date.parse(row.published_at) : NaN;
      if (!id || !title || !/^https:\/\//u.test(url) || !Number.isFinite(publishedAt)) continue;
      articles.push({
        id,
        title,
        summary: typeof row.summary === "string" && row.summary.trim() ? row.summary.trim() : "Mở bài viết để xem nội dung đầy đủ.",
        source: typeof row.source === "string" && row.source.trim() ? row.source.trim() : "Tin thị trường",
        url,
        publishedAt,
        symbols: Array.isArray(row.symbols) ? [...new Set(row.symbols.filter((item): item is string => typeof item === "string"))] : [],
        sentiment: fallbackSentiment(row.sentiment),
      });
    }
    return articles;
  } catch {
    return [];
  }
}

function translationJson(content: string): unknown {
  const trimmed = content.trim();
  try { return JSON.parse(trimmed); } catch { /* try fenced/embedded JSON below */ }
  const withoutFence = trimmed.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();
  try { return JSON.parse(withoutFence); } catch { /* try object bounds below */ }
  const start = withoutFence.indexOf("{");
  const end = withoutFence.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("TRANSLATION_INVALID_JSON");
  return JSON.parse(withoutFence.slice(start, end + 1));
}

function readTranslations(value: unknown): TranslationItem[] {
  if (!value || typeof value !== "object") return [];
  const translations = (value as { translations?: unknown }).translations;
  if (!Array.isArray(translations)) return [];
  const result: TranslationItem[] = [];
  for (const item of translations) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    const id = typeof candidate.id === "string" ? candidate.id : "";
    const title = typeof candidate.title === "string" ? candidate.title.trim() : "";
    const summary = typeof candidate.summary === "string" ? candidate.summary.trim() : "";
    if (id && title) result.push({ id, title, summary });
  }
  return result;
}

async function providerFetch(env: MarketNewsEnv, body: string, signal: AbortSignal): Promise<Response> {
  const providerKey = env.VIETAPI_API_KEY?.trim() ?? "";
  if (!providerKey) throw new Error("TRANSLATION_NOT_CONFIGURED");
  const config = supabaseConfig(env);
  if (config && /^sk-[A-Za-z0-9._-]+$/u.test(providerKey) && providerKey.length <= 512) {
    return fetch(`${config.url}/functions/v1/vietapi-proxy`, {
      method: "POST",
      headers: {
        "X-Sidekick-Provider-Key": providerKey,
        Authorization: `Bearer ${config.key}`,
        apikey: config.key,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body,
      signal,
    });
  }
  return fetch(VIETAPI_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${providerKey}`, "Content-Type": "application/json", Accept: "application/json" },
    body,
    signal,
  });
}

async function translateArticles(env: MarketNewsEnv, articles: NewsArticle[]): Promise<{ articles: NewsArticle[]; requested: number; completed: number }> {
  const candidates = articles.filter((article) => !looksVietnamese(article.title) || !looksVietnamese(article.summary)).slice(0, 50);
  if (!candidates.length) return { articles, requested: 0, completed: 0 };
  if (!env.VIETAPI_API_KEY?.trim()) return { articles, requested: candidates.length, completed: 0 };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TRANSLATION_TIMEOUT_MS);
  try {
    const requestBody = JSON.stringify({
      model: env.NEWS_TRANSLATION_MODEL?.trim() || "deepseek-v4-flash",
      messages: [
        {
          role: "system",
          content: "Translate market-news text faithfully into natural Vietnamese. Do not add, remove or speculate about facts. Preserve ticker symbols, proper names, company/person names, numbers, dates, prices and standard finance terms such as ETF, CPI, FOMC, Fed, BTC, ETH and XAU. Return ONLY valid JSON in this exact shape: {\"translations\":[{\"id\":\"same id\",\"title\":\"Vietnamese title\",\"summary\":\"Vietnamese summary\"}]}. Keep every supplied id exactly unchanged.",
        },
        {
          role: "user",
          content: JSON.stringify({ articles: candidates.map((article) => ({ id: article.id, title: article.title.slice(0, 1_000), summary: article.summary.slice(0, 2_000) })) }),
        },
      ],
    });
    const response = await providerFetch(env, requestBody, controller.signal);
    if (!response.ok) return { articles, requested: candidates.length, completed: 0 };
    const payload = await boundedJson(response, MAX_AI_RESPONSE_BYTES) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) return { articles, requested: candidates.length, completed: 0 };
    const translations = readTranslations(translationJson(content));
    const byId = new Map(translations.map((item) => [item.id, item]));
    let completed = 0;
    const translated = articles.map((article) => {
      const item = byId.get(article.id);
      if (!item) return article;
      completed += 1;
      return { ...article, title: item.title, summary: item.summary || article.summary };
    });
    return { articles: translated, requested: candidates.length, completed };
  } catch {
    return { articles, requested: candidates.length, completed: 0 };
  } finally {
    clearTimeout(timeout);
  }
}

export async function onRequest(context: Context): Promise<Response> {
  if (context.request.method !== "GET") return Response.json({ error: "METHOD_NOT_ALLOWED" }, { status: 405 });
  const symbol = normalizeSymbol(new URL(context.request.url).searchParams.get("symbol"));
  let articles = await fetchSupabaseNews(context.env, symbol);
  if (!articles.length) {
    const feeds = await Promise.all(FEED_URLS.map(fetchFeed));
    const unique = new Map<string, NewsArticle>();
    for (const article of feeds.flat()) if (!unique.has(article.url)) unique.set(article.url, article);
    articles = [...unique.values()];
  }
  articles = articles.sort((left, right) => right.publishedAt - left.publishedAt).slice(0, 50);
  if (!articles.length) return Response.json({ error: "MARKET_NEWS_UNAVAILABLE" }, { status: 503 });
  const translated = await translateArticles(context.env, articles);
  const complete = translated.requested === translated.completed;
  return Response.json(
    { articles: translated.articles, translation: { locale: "vi", requested: translated.requested, completed: translated.completed, complete } },
    { headers: { "Cache-Control": "public, max-age=45, stale-while-revalidate=120", "X-News-Translation-Complete": complete ? "1" : "0" } },
  );
}
