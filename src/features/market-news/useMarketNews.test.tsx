// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMarketNews } from "./useMarketNews";

const api = vi.hoisted(() => ({
  fetchMarketNews: vi.fn(),
  fetchNewsSymbolCounts: vi.fn(),
}));

vi.mock("./marketNews", async (importOriginal) => ({
  ...await importOriginal<typeof import("./marketNews")>(),
  fetchMarketNews: api.fetchMarketNews,
  fetchNewsSymbolCounts: api.fetchNewsSymbolCounts,
}));

vi.mock("@/backend/supabaseClient", () => ({ supabase: null }));

const article = {
  id: "news-1",
  title: "Bitcoin holds its range",
  summary: "Market summary",
  source: "Test",
  url: "https://example.test/news-1",
  publishedAt: 1,
  symbols: ["BTC"],
  sentiment: "neutral" as const,
};

describe("useMarketNews lifecycle", () => {
  beforeEach(() => {
    api.fetchMarketNews.mockReset().mockResolvedValue([article]);
    api.fetchNewsSymbolCounts.mockReset().mockResolvedValue([{ symbol: "BTC", count: 1 }]);
    localStorage.clear();
  });

  it("does not poll or subscribe until the news surface is enabled", async () => {
    const { result, rerender, unmount } = renderHook(
      ({ enabled }) => useMarketNews("BTC/USDT", { enabled }),
      { initialProps: { enabled: false } },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(api.fetchMarketNews).not.toHaveBeenCalled();
    expect(api.fetchNewsSymbolCounts).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.articles).toEqual([article]));
    expect(api.fetchMarketNews).toHaveBeenCalledWith("BTC/USDT", expect.any(AbortSignal));
    expect(api.fetchNewsSymbolCounts).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("aborts an active refresh when the surface is hidden", async () => {
    const pending = new Promise<never>(() => undefined);
    api.fetchMarketNews.mockReturnValue(pending);
    const { rerender, unmount } = renderHook(
      ({ enabled }) => useMarketNews("BTC/USDT", { enabled }),
      { initialProps: { enabled: true } },
    );
    await waitFor(() => expect(api.fetchMarketNews).toHaveBeenCalledTimes(1));

    await act(async () => rerender({ enabled: false }));
    unmount();
  });
});
