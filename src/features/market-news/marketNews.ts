export type MarketNewsSentiment = "positive" | "negative" | "neutral";

export interface MarketNewsItem {
  id: string;
  title: string;
  summary: string;
  source: string;
  url: string;
  publishedAt: number;
  symbols: string[];
  sentiment: MarketNewsSentiment;
}

interface MarketNewsApiResponse {
  articles?: Array<{
    id?: unknown;
    title?: unknown;
    summary?: unknown;
    source?: unknown;
    url?: unknown;
    publishedAt?: unknown;
    symbols?: unknown;
    sentiment?: unknown;
  }>;
}

async function loadSupabase() {
  const module = await import("@/backend/supabaseClient");
  return module.supabase;
}

function fallbackSentiment(value: unknown): MarketNewsSentiment {
  return value === "positive" || value === "negative" || value === "neutral" ? value : "neutral";
}

function newsBaseSymbol(symbol?: string): string | undefined {
  const normalized = symbol?.trim().toUpperCase().replace(/(?:USDT|USDC|BUSD|USD|PERP)$/u, "") ?? "";
  return /^[A-Z0-9]{2,20}$/u.test(normalized) ? normalized : undefined;
}

function normalizeApiArticles(payload: MarketNewsApiResponse): MarketNewsItem[] {
  if (!Array.isArray(payload.articles)) throw new Error("MARKET_NEWS_API_INVALID");
  const unique = new Map<string, MarketNewsItem>();
  for (const article of payload.articles) {
    const id = typeof article.id === "string" ? article.id : "";
    const title = typeof article.title === "string" ? article.title.trim() : "";
    const url = typeof article.url === "string" ? article.url : "";
    const publishedAt = typeof article.publishedAt === "number" ? article.publishedAt : NaN;
    if (!id || !title || !/^https:\/\//u.test(url) || !Number.isFinite(publishedAt)) continue;
    if (!unique.has(url)) unique.set(url, {
      id,
      title,
      summary: typeof article.summary === "string" && article.summary.trim() ? article.summary : "Mở bài viết để xem nội dung đầy đủ.",
      source: typeof article.source === "string" && article.source.trim() ? article.source : "Tin thị trường",
      url,
      publishedAt,
      symbols: Array.isArray(article.symbols) ? [...new Set(article.symbols.filter((item): item is string => typeof item === "string"))] : [],
      sentiment: fallbackSentiment(article.sentiment),
    });
  }
  return [...unique.values()].sort((left, right) => right.publishedAt - left.publishedAt);
}

async function fetchMarketNewsApi(symbol?: string, signal?: AbortSignal): Promise<MarketNewsItem[]> {
  const baseSymbol = newsBaseSymbol(symbol);
  const endpoint = baseSymbol ? `/api/market-news?symbol=${encodeURIComponent(baseSymbol)}` : "/api/market-news";
  const response = await fetch(endpoint, { headers: { Accept: "application/json" }, signal });
  if (!response.ok) throw new Error(`MARKET_NEWS_API_${response.status}`);
  return normalizeApiArticles(await response.json() as MarketNewsApiResponse);
}

async function fetchDirectSupabaseMarketNews(symbol?: string): Promise<MarketNewsItem[]> {
  const supabase = await loadSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_news_feed", { p_symbol: newsBaseSymbol(symbol) ?? null, p_limit: 50, p_before: null });
  if (error || !data?.length) return [];
  return data.map((row: { id: string; title: string; summary: string | null; source: string; canonical_url: string; published_at: string | null; symbols: string[] | null; sentiment: string | null }) => ({
    id: row.id,
    title: row.title,
    summary: row.summary || "Mở bài viết để xem nội dung đầy đủ.",
    source: row.source || "Tin thị trường",
    url: row.canonical_url,
    publishedAt: row.published_at ? Date.parse(row.published_at) : Date.now(),
    symbols: row.symbols ?? [],
    sentiment: row.sentiment === "BULLISH" ? "positive" : row.sentiment === "BEARISH" ? "negative" : "neutral",
  } satisfies MarketNewsItem)).sort((left, right) => right.publishedAt - left.publishedAt);
}

export async function fetchMarketNews(symbol?: string, signal?: AbortSignal): Promise<MarketNewsItem[]> {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  try {
    const articles = await fetchMarketNewsApi(symbol, signal);
    if (articles.length) return articles;
  } catch (cause) {
    if (signal?.aborted || (cause instanceof DOMException && cause.name === "AbortError")) throw cause;
    const direct = await fetchDirectSupabaseMarketNews(symbol);
    if (direct.length) return direct;
    throw cause;
  }
  return fetchDirectSupabaseMarketNews(symbol);
}

export async function fetchNewsSymbolCounts(): Promise<Array<{ symbol: string; count: number }>> {
  const supabase = await loadSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("get_news_symbol_counts");
  if (error) return [];
  return (data ?? []).map((row: { symbol: string; event_count: number }) => ({ symbol: row.symbol, count: Number(row.event_count) }));
}

export function formatNewsTime(value: number): string {
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - value) / 60_000));
  if (elapsedMinutes < 1) return "Vừa xong";
  if (elapsedMinutes < 60) return `${elapsedMinutes} phút trước`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours} giờ trước`;
  return new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(value);
}
