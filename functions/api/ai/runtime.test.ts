import { describe, expect, it, vi } from "vitest";
import { createAiRun, decideAiAction, getAiRun, normalizeSidekickContext, streamAiRun } from "./runtime";

describe("AI platform runtime", () => {
  it("normalizes an authenticated chart context and creates a queued run", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/ticker/24hr")) {
        return new Response(JSON.stringify({ symbol: "BTCUSDT", lastPrice: "100", priceChangePercent: "1", highPrice: "110", lowPrice: "90", quoteVolume: "1000" }));
      }
      if (url.includes("/klines")) {
        const rows = Array.from({ length: 70 }, (_, index) => {
          const open = index * 14_400_000;
          return [open, "99", "101", "98", String(100 + index / 100), "10", open + 14_399_999];
        });
        return new Response(JSON.stringify(rows));
      }
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Đã kiểm tra chart.\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const context = normalizeSidekickContext({
      workspaceId: "ws-test",
      conversationScope: "CHART",
      chartContext: { symbol: "BTCUSDT", timeframe: "4H", exchange: "BINANCE", indicators: [], drawings: [] },
    });
    const result = await createAiRun({ version: "1.0.0", message: "Phân tích chart", context }, { VIETAPI_API_KEY: "sk-test-runtime" });
    expect(result.created.status).toBe("QUEUED");
    expect(result.created.streamUrl).toContain(result.created.runId);
    await result.execute;
    expect(streamAiRun(result.created.runId).status).toBe(200);
    vi.restoreAllMocks();
  });

  it("honors an explicit symbol and timeframe in the user question", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("/ticker/24hr")) return new Response(JSON.stringify({ symbol: "BTCUSDT", lastPrice: "100", priceChangePercent: "0", highPrice: "101", lowPrice: "99", quoteVolume: "1000" }));
      if (url.includes("/klines")) {
        const rows = Array.from({ length: 70 }, (_, index) => { const open = index * 900_000; return [open, "99", "101", "98", String(100 + index / 100), "10", open + 899_999]; });
        return new Response(JSON.stringify(rows));
      }
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const context = normalizeSidekickContext({ workspaceId: "ws-test", conversationScope: "CHART", chartContext: { symbol: "ETHUSDT", timeframe: "4H", exchange: "BINANCE", indicators: [], drawings: [] } });
    const result = await createAiRun({ version: "1.0.0", message: "BTC khung M15 đang có xu hướng gì?", context }, { VIETAPI_API_KEY: "sk-test-runtime" });
    await result.execute;
    expect(urls.some((url) => url.includes("symbol=BTCUSDT"))).toBe(true);
    expect(urls.some((url) => url.includes("interval=15m"))).toBe(true);
    vi.restoreAllMocks();
  });

  it("can decide a persisted action after a different isolate created the run", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("sidekick_get_ai_action_preview")) {
        return new Response(JSON.stringify({
          runId: "run-remote",
          status: "PENDING",
          action: { id: "action-remote", type: "SAVE_SCANNER", permission: "SAFE_WRITE", payload: { symbol: "BTCUSDT" }, evidenceIds: [], expiresAt: Date.now() + 60_000, requiresConfirmation: true },
        }));
      }
      return new Response(JSON.stringify({ status: "CONFIRMED" }));
    }));
    const result = await decideAiAction("run-remote", "action-remote", "CONFIRM", "user-remote", { SUPABASE_URL: "https://supabase.test", SUPABASE_SECRET_KEY: "sb_secret_test" });
    expect(result.status).toBe("CONFIRMED");
    expect(result.action.id).toBe("action-remote");
    expect(calls).toHaveLength(2);
    vi.restoreAllMocks();
  });

  it("uses the validated browser market snapshot when Binance blocks the edge", async () => {
    const urls: string[] = [];
    const providerBodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("www.binance.com/fapi")) return new Response("", { status: 403 });
      if (url.includes("api.vietapi.tech")) providerBodies.push(String(init?.body ?? ""));
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Fallback worked\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const candles = Array.from({ length: 70 }, (_, index) => {
      const openTime = index * 14_400_000;
      return { openTime, closeTime: openTime + 14_399_999, open: 100, high: 102, low: 98, close: 101, volume: 10, closed: true };
    });
    const context = normalizeSidekickContext({
      workspaceId: "ws-browser-fallback",
      conversationScope: "CHART",
      selectedSymbol: "BTCUSDT",
      selectedTimeframe: "4H",
      chartContext: { symbol: "BTCUSDT", timeframe: "4H", exchange: "BINANCE", indicators: [], drawings: [] },
      marketContext: {
        version: 1,
        contextId: "browser-market",
        market: { symbol: "BTCUSDT", timeframe: "4H", currentPrice: 101, updatedAt: Date.now() },
        candles: { primary: { timeframe: "4H", candles } },
      },
    });
    const result = await createAiRun({ version: "1.0.0", message: "PhĂ¢n tĂ­ch chart", context }, { VIETAPI_API_KEY: "sk-test-runtime" });
    await result.execute;
    const run = getAiRun(result.created.runId);
    expect(run?.status).toBe("COMPLETED");
    expect(run?.response?.summary).toBe("Fallback worked");
    expect(urls.some((url) => url.includes("www.binance.com/fapi"))).toBe(true);
    expect(urls.some((url) => url.includes("api.vietapi.tech"))).toBe(true);
    expect(providerBodies.join("\n")).toContain("CLIENT_BINANCE_LIVE");
    expect(providerBodies.join("\n")).not.toContain("may be slightly stale");
    vi.restoreAllMocks();
  });

  it("keeps dashboard engine facts when the edge fetches fresh Binance candles", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/ticker/24hr")) return new Response(JSON.stringify({ symbol: "BTCUSDT", lastPrice: "101", priceChangePercent: "1", highPrice: "105", lowPrice: "95", quoteVolume: "1000" }));
      if (url.includes("/klines")) {
        const rows = Array.from({ length: 70 }, (_, index) => { const open = index * 900_000; return [open, "99", "102", "98", "101", "10", open + 899_999]; });
        return new Response(JSON.stringify(rows));
      }
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Engine read\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const candles = Array.from({ length: 70 }, (_, index) => ({ openTime: index * 900_000, closeTime: index * 900_000 + 899_999, open: 99, high: 102, low: 98, close: 101, volume: 10, closed: true }));
    const context = normalizeSidekickContext({
      workspaceId: "ws-engine-facts",
      conversationScope: "CHART",
      selectedSymbol: "BTCUSDT",
      selectedTimeframe: "15M",
      chartContext: { symbol: "BTCUSDT", timeframe: "15M", exchange: "BINANCE", indicators: [], drawings: [] },
      marketContext: {
        version: 1,
        contextId: "engine-market",
        market: { symbol: "BTCUSDT", timeframe: "15M", currentPrice: 101 },
        candles: { primary: { timeframe: "15M", candles } },
        engine: {
          pivot: { p: 100, r1: 104, s1: 96 },
          trendlines: [{ id: "support-1", side: "LOWER", price: 98, touches: 3, tradeEligible: true }],
          fibonacci: { direction: "BULLISH", levels: [{ ratio: 0.618, price: 97.64, role: "RETRACEMENT", qualified: true }] },
          volume: { state: "AVAILABLE", poc: { low: 99, high: 99 }, breakoutQuality: "HIGH" },
        },
      },
    });
    const result = await createAiRun({ version: "1.0.0", message: "Äá»c engine", context }, { VIETAPI_API_KEY: "sk-test-runtime" });
    await result.execute;
    const evidence = getAiRun(result.created.runId)?.response?.evidence ?? [];
    expect(evidence.find((item) => item.id === "engine.pivot")?.value).toMatchObject({ p: 100, r1: 104, s1: 96 });
    expect(evidence.map((item) => item.id)).toEqual(expect.arrayContaining(["engine.trendlines", "engine.fibonacci", "engine.volume"]));
    vi.restoreAllMocks();
  });

  it("only previews a persistent alert when a deterministic bar-close rule was parsed", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/ticker/24hr")) return new Response(JSON.stringify({ symbol: "BTCUSDT", lastPrice: "69000", priceChangePercent: "1", highPrice: "70000", lowPrice: "68000", quoteVolume: "1000" }));
      if (url.includes("/klines")) {
        const rows = Array.from({ length: 70 }, (_, index) => { const open = index * 14_400_000; return [open, "68000", "70000", "67500", "69000", "10", open + 14_399_999]; });
        return new Response(JSON.stringify(rows));
      }
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Alert ready\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const context = normalizeSidekickContext({ workspaceId: "ws-alert", conversationScope: "CHART", chartContext: { symbol: "BTCUSDT", timeframe: "4H", exchange: "BINANCE", indicators: [], drawings: [] } });
    const result = await createAiRun({ version: "1.0.0", message: "create alert BTCUSDT 4H close > 70000 and RSI > 60", context }, { VIETAPI_API_KEY: "sk-test-runtime" });
    await result.execute;
    const action = getAiRun(result.created.runId)?.response?.actions[0];
    expect(action?.type).toBe("CREATE_ALERT");
    expect(action?.payload.definition).toMatchObject({ symbol: "BTCUSDT", timeframe: "4H", trigger: "bar_close" });
    vi.restoreAllMocks();
  });
});
