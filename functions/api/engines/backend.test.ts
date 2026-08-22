import { describe, expect, it, vi } from "vitest";
import { handleEngineSnapshotRequest, type DemoPagesContext } from "./backend";

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function context(init: RequestInit = {}): DemoPagesContext {
  return {
    request: new Request("https://app.test/api/engines/snapshot", {
      ...init,
      headers: {
        Origin: "https://app.test",
        Authorization: "Bearer user-token",
        ...(init.headers ?? {}),
      },
    }),
    params: { path: "snapshot" },
    env: {
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
    },
  };
}

describe("engine snapshot backend", () => {
  it("requires a Supabase Auth JWT", async () => {
    const result = await handleEngineSnapshotRequest({
      ...context(),
      request: new Request("https://app.test/api/engines/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
    });
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ error: "AUTH_REQUIRED" });
  });

  it("verifies the user JWT and records the snapshot with the server user id", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) {
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer user-token");
        return response({ id: "user-1" });
      }
      if (url.endsWith("/rpc/record_engine_snapshot")) {
        const headers = new Headers(init?.headers);
        expect(headers.get("apikey")).toBe("sb_secret_test");
        expect(headers.get("Authorization")).toBeNull();
        const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(payload.p_user_id).toBe("user-1");
        expect(payload.p_engine_id).toBe("trendline-v2");
        return response([{ id: "snapshot-1", user_id: "user-1" }]);
      }
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await handleEngineSnapshotRequest(context({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        engineId: "trendline-v2",
        engineVersion: "2.1.0",
        symbol: "BTCUSDT",
        timeframe: "1h",
        snapshotId: "BTCUSDT:1h:123",
        asOfCloseTime: 123,
        payload: { direction: "UP" },
      }),
    }));

    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ snapshot: { id: "snapshot-1", user_id: "user-1" } });
    vi.unstubAllGlobals();
  });
});
