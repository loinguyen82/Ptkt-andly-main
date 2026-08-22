import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchMarketNews, fetchNewsSymbolCounts, type MarketNewsItem } from "./marketNews";

const REFRESH_INTERVAL_MS = 60_000;
const READ_STORAGE_KEY = "spidertrend.market-news.read.v1";

function loadReadIds(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(READ_STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string").slice(-500) : [];
  } catch {
    return [];
  }
}

function newsErrorMessage(cause: unknown): string {
  if (cause instanceof DOMException && cause.name === "AbortError") return "";
  const code = cause instanceof Error ? cause.message : "";
  if (code.startsWith("MARKET_NEWS_FALLBACK_")) return "Nguồn tin dự phòng đang tạm gián đoạn.";
  return "Không thể tải tin tức thị trường.";
}

export function useMarketNews(
  selectedSymbol?: string,
  options: { enabled?: boolean } = {},
) {
  const enabled = options.enabled ?? true;
  const [articles, setArticles] = useState<MarketNewsItem[]>([]);
  const [readIds, setReadIds] = useState<string[]>(loadReadIds);
  const [symbolCounts, setSymbolCounts] = useState<Array<{ symbol: string; count: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const requestRef = useRef(0);
  const abortRef = useRef<AbortController>();

  const refresh = useCallback(async () => {
    const requestId = ++requestRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const [next, counts] = await Promise.all([
        fetchMarketNews(selectedSymbol, controller.signal),
        fetchNewsSymbolCounts(),
      ]);
      if (requestId !== requestRef.current) return;
      setArticles(next);
      setSymbolCounts(counts);
      setError(undefined);
    } catch (cause) {
      if (requestId !== requestRef.current || controller.signal.aborted) return;
      const message = newsErrorMessage(cause);
      if (message) setError(message);
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [selectedSymbol]);

  useEffect(() => {
    if (!enabled) {
      abortRef.current?.abort();
      setLoading(false);
      return undefined;
    }
    void refresh();
    const interval = window.setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(interval);
      abortRef.current?.abort();
    };
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    let cleanupChannel: (() => void) | undefined;
    void import("@/backend/supabaseClient").then(({ supabase }) => {
      if (!active || !supabase) return;
      const channel = supabase.channel("market-news-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "news_events" }, () => void refresh())
        .on("postgres_changes", { event: "*", schema: "public", table: "news_event_symbols" }, () => void refresh())
        .subscribe();
      cleanupChannel = () => { void supabase.removeChannel(channel); };
    }).catch(() => undefined);
    return () => {
      active = false;
      cleanupChannel?.();
    };
  }, [enabled, refresh]);

  useEffect(() => {
    try { localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(readIds)); } catch { /* Storage can be unavailable in privacy mode. */ }
  }, [readIds]);

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const markRead = useCallback((id: string) => setReadIds((current) => current.includes(id) ? current : [...current.slice(-499), id]), []);
  const markAllRead = useCallback(() => setReadIds((current) => [...new Set([...current, ...articles.map((article) => article.id)])].slice(-500)), [articles]);
  const unreadCount = useMemo(() => articles.reduce((count, article) => count + (readSet.has(article.id) ? 0 : 1), 0), [articles, readSet]);

  return { articles, symbolCounts, loading, error, refresh, unreadCount, isRead: (id: string) => readSet.has(id), markRead, markAllRead };
}
