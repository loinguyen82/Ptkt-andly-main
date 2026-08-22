import { describe, expect, it, vi } from "vitest";
import { onRequest } from "./state";
import type { DemoPagesContext } from "../demo/backend";

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function context(init: RequestInit = {}): DemoPagesContext {
  return {
    request: new Request("https://app.test/api/sidekick/state", {
      ...init,
      headers: { Origin: "https://app.test", Authorization: "Bearer user-token", ...(init.headers ?? {}) },
    }),
    params: {},
    env: { SUPABASE_URL: "https://project.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" },
  };
}

describe("sidekick state backend", () => {
  it("requires a Supabase Auth JWT", async () => {
    const result = await onRequest({ ...context(), request: new Request("https://app.test/api/sidekick/state") });
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ error: "AUTH_REQUIRED" });
  });

  it("verifies the user then saves only validated chat state through a privileged RPC", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) {
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer user-token");
        return response({ id: "user-1" });
      }
      if (url.endsWith("/rpc/sidekick_save_state")) {
        const headers = new Headers(init?.headers);
        expect(headers.get("apikey")).toBe("sb_secret_test");
        expect(headers.get("Authorization")).toBeNull();
        const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(payload.p_user_id).toBe("user-1");
        expect(payload.p_market_fingerprint).toBe("BTCUSDT:1h");
        expect(payload.p_messages).toHaveLength(1);
        return response([{ model: "deepseek-v4-flash", messages: [] }]);
      }
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await onRequest(context({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        marketFingerprint: "BTCUSDT:1h",
        model: "deepseek-v4-flash",
        messages: [{ id: "user-1720000000000-1", role: "user", content: "Xu hướng thế nào?", createdAt: 1720000000000 }],
      }),
    }));
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ state: { model: "deepseek-v4-flash", messages: [] } });
    vi.unstubAllGlobals();
  });

  it("rejects malformed client message ids before calling Supabase", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/v1/user")) return response({ id: "user-1" });
      throw new Error("The RPC must not be called for invalid input");
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await onRequest(context({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ marketFingerprint: "BTCUSDT:1h", model: "deepseek-v4-flash", messages: [{ id: "x", role: "user", content: "test", createdAt: 1 }] }),
    }));
    expect(result.status).toBe(400);
    expect(await result.json()).toEqual({ error: "INVALID_MESSAGES" });
    vi.unstubAllGlobals();
  });
});
