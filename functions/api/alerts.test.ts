import { describe, expect, it, vi } from "vitest";
import { onRequest } from "./alerts";

const env = { SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test" };

describe("persistent alerts API", () => {
  it("lists only the authenticated user's alert rows", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      expect(url).toContain("owner_id=eq.user-1");
      return new Response(JSON.stringify([{ id: "a1", name: "BTC alert", status: "ACTIVE", definition: {} }]));
    }));
    const response = await onRequest({ env, request: new Request("https://app.test/api/alerts", { headers: { Authorization: "Bearer access-token" } }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ alerts: [{ id: "a1", name: "BTC alert", status: "ACTIVE", definition: {} }] });
    vi.restoreAllMocks();
  });

  it("validates and persists a confirmed bar-close rule", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input); urls.push(url);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      if (url.includes("sidekick_get_or_create_workspace")) return new Response(JSON.stringify("workspace-1"));
      return new Response(JSON.stringify([{ id: "alert-1", status: "ACTIVE" }]), { status: 201 });
    }));
    const response = await onRequest({ env, request: new Request("https://app.test/api/alerts", {
      method: "POST",
      headers: { Authorization: "Bearer access-token", "Content-Type": "application/json" },
      body: JSON.stringify({ definition: { symbol: "BTCUSDT", timeframe: "4H", conditions: [{ field: "CLOSE", operator: ">", value: 70_000 }], trigger: "bar_close" } }),
    }) });
    expect(response.status).toBe(201);
    expect(urls.some((url) => url.includes("sidekick_get_or_create_workspace"))).toBe(true);
    expect(urls.some((url) => url.endsWith("/rest/v1/alerts"))).toBe(true);
    vi.restoreAllMocks();
  });
});

