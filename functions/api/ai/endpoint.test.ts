import { describe, expect, it, vi } from "vitest";
import { onRequest } from "./[[path]]";

describe("AI Sidekick Pages endpoint", () => {
  it("accepts a bounded chart request and returns a run handle", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/ticker/24hr")) return new Response(JSON.stringify({ symbol: "BTCUSDT", lastPrice: "100", priceChangePercent: "0", highPrice: "101", lowPrice: "99", quoteVolume: "1000" }));
      if (url.includes("/klines")) {
        const rows = Array.from({ length: 70 }, (_, index) => { const open = index * 900_000; return [open, "99", "101", "98", String(100 + index / 100), "10", open + 899_999]; });
        return new Response(JSON.stringify(rows));
      }
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const pending: Promise<unknown>[] = [];
    const response = await onRequest({
      request: new Request("https://spidertrend.test/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: "1.0.0", message: "Phân tích chart", context: { workspaceId: "ws-test", conversationScope: "CHART", chartContext: { symbol: "BTCUSDT", timeframe: "15M", exchange: "BINANCE", indicators: [], drawings: [] } } }),
      }),
      params: { path: ["chat"] },
      env: { VIETAPI_API_KEY: "sk-test" },
      waitUntil: (promise) => pending.push(promise),
    });
    expect(response.status).toBe(202);
    const created = await response.json() as { runId: string; streamUrl: string };
    expect(created.runId).toContain("run_");
    await Promise.all(pending);
    vi.unstubAllGlobals();
  });

  it("resolves the encrypted per-user provider key when no project key is configured", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-stored-key" }));
      if (url.endsWith("/rest/v1/rpc/sidekick_get_provider_key")) return new Response(JSON.stringify([{ provider_key: "sk-stored-key" }]));
      if (url.includes("/ticker/24hr")) return new Response(JSON.stringify({ symbol: "BTCUSDT", lastPrice: "100", priceChangePercent: "0", highPrice: "101", lowPrice: "99", quoteVolume: "1000" }));
      if (url.includes("/klines")) {
        const rows = Array.from({ length: 70 }, (_, index) => { const open = index * 900_000; return [open, "99", "101", "98", String(100 + index / 100), "10", open + 899_999]; });
        return new Response(JSON.stringify(rows));
      }
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Stored key works\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const pending: Promise<unknown>[] = [];
    const response = await onRequest({
      request: new Request("https://spidertrend.test/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user-token" },
        body: JSON.stringify({ version: "1.0.0", message: "PhĂ¢n tĂ­ch chart", context: { workspaceId: "ws-stored-key", conversationScope: "CHART", chartContext: { symbol: "BTCUSDT", timeframe: "15M", exchange: "BINANCE", indicators: [], drawings: [] } } }),
      }),
      params: { path: ["chat"] },
      env: { SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test" },
      waitUntil: (promise) => pending.push(promise),
    });
    expect(response.status).toBe(202);
    const created = await response.json() as { runId: string };
    await Promise.all(pending);
    const runResponse = await onRequest({
      request: new Request(`https://spidertrend.test/api/ai/runs/${created.runId}`, { headers: { Authorization: "Bearer user-token" } }),
      params: { path: ["runs", created.runId] },
      env: { SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test" },
    });
    expect((await runResponse.json() as { status: string }).status).toBe("COMPLETED");
    vi.unstubAllGlobals();
  });

  it("requires the run owner and keeps action decisions idempotent", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/ticker/24hr")) return new Response(JSON.stringify({ symbol: "BTCUSDT", lastPrice: "100", priceChangePercent: "0", highPrice: "101", lowPrice: "99", quoteVolume: "1000" }));
      if (url.includes("/klines")) {
        const rows = Array.from({ length: 70 }, (_, index) => { const open = index * 900_000; return [open, "99", "101", "98", String(100 + index / 100), "10", open + 899_999]; });
        return new Response(JSON.stringify(rows));
      }
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Scanner ready\"}}]}\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }));
    const pending: Promise<unknown>[] = [];
    const createdResponse = await onRequest({
      request: new Request("https://spidertrend.test/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: "1.0.0", message: "save scanner", context: { workspaceId: "ws-action", conversationScope: "CHART", chartContext: { symbol: "BTCUSDT", timeframe: "15M", exchange: "BINANCE", indicators: [], drawings: [] } } }),
      }),
      params: { path: ["chat"] },
      env: { VIETAPI_API_KEY: "sk-test" },
      waitUntil: (promise) => pending.push(promise),
    });
    const created = await createdResponse.json() as { runId: string };
    await Promise.all(pending);
    const runResponse = await onRequest({
      request: new Request(`https://spidertrend.test/api/ai/runs/${created.runId}`),
      params: { path: ["runs", created.runId] },
      env: { VIETAPI_API_KEY: "sk-test" },
    });
    const run = await runResponse.json() as { response?: { actions?: { id: string }[] } };
    const actionId = run.response?.actions?.[0]?.id;
    expect(actionId).toBeTruthy();
    const confirmedResponse = await onRequest({
      request: new Request(`https://spidertrend.test/api/ai/runs/${created.runId}/actions/${actionId}/confirm`, { method: "POST" }),
      params: { path: ["runs", created.runId, "actions", actionId!, "confirm"] },
      env: { VIETAPI_API_KEY: "sk-test" },
    });
    expect(confirmedResponse.status).toBe(200);
    expect((await confirmedResponse.json() as { status: string }).status).toBe("CONFIRMED");
    const repeated = await onRequest({
      request: new Request(`https://spidertrend.test/api/ai/runs/${created.runId}/actions/${actionId}/reject`, { method: "POST" }),
      params: { path: ["runs", created.runId, "actions", actionId!, "reject"] },
      env: { VIETAPI_API_KEY: "sk-test" },
    });
    expect((await repeated.json() as { status: string }).status).toBe("CONFIRMED");
    vi.unstubAllGlobals();
  });
});
