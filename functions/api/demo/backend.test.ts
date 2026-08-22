import { describe, expect, it, vi } from "vitest";
import { createDemoFuturesAccount } from "../../../src/features/futures-demo/demoFuturesEngine";
import { handleDemoRequest, type DemoPagesContext } from "./backend";

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function context(path: string, init: RequestInit = {}): DemoPagesContext {
  return {
    request: new Request(`https://app.test/api/demo/${path}`, {
      ...init,
      headers: {
        Origin: "https://app.test",
        Authorization: "Bearer user-token",
        ...(init.headers ?? {}),
      },
    }),
    params: { path },
    env: {
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
    },
  };
}

describe("Supabase demo backend", () => {
  it("requires a Supabase Auth JWT", async () => {
    const result = await handleDemoRequest({ ...context("account"), request: new Request("https://app.test/api/demo/account") });
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ error: "AUTH_REQUIRED" });
  });

  it("executes orders with the server mark price instead of a client-supplied price", async () => {
    const initial = createDemoFuturesAccount();
    const committed = { ...initial, availableBalance: 9_995.96, positions: [{
      id: "position-1700000000000-1",
      symbol: "BTCUSDT",
      side: "LONG" as const,
      quantity: 0.2,
      entryPrice: 100,
      leverage: 2,
      marginMode: "CROSS" as const,
      margin: 10,
      liquidationPrice: 50.5,
      openedAt: 1700000000000,
    }],
      markPrices: { BTCUSDT: 100 }, nextSequence: 2 };
    const accountRow = { id: "account-1", user_id: "user-1", state: initial, state_version: 0, created_at: "x", updated_at: "x" };
    const committedRow = { ...accountRow, state: committed, state_version: 1, updated_at: "y" };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) {
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer user-token");
        return response({ id: "user-1" });
      }
      if (url.endsWith("/rpc/demo_get_or_create_account")) return response([accountRow]);
      if (url.includes("fapi.binance.com/fapi/v1/ticker/price")) return response({ symbol: "BTCUSDT", price: "100" });
      if (url.endsWith("/rpc/demo_commit_state")) {
        const headers = new Headers(init?.headers);
        expect(headers.get("apikey")).toBe("sb_secret_test");
        expect(headers.get("Authorization")).toBeNull();
        const payload = JSON.parse(String(init?.body)) as { p_state?: { positions?: Array<{ entryPrice: number }> } };
        expect(payload.p_state?.positions?.[0]?.entryPrice).toBe(100);
        return response([committedRow]);
      }
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await handleDemoRequest(context("order", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "order-test-1" },
      body: JSON.stringify({
        symbol: "BTCUSDT", side: "LONG", type: "MARKET", marginMode: "CROSS",
        leverage: 2, margin: 10, markPrice: 1,
      }),
    }));

    expect(result.status).toBe(200);
    expect((await result.json() as { status: string }).status).toBe("FILLED");
    expect(fetchMock).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("rejects malformed order input as a client error", async () => {
    const accountRow = {
      id: "account-1",
      user_id: "user-1",
      state: createDemoFuturesAccount(),
      state_version: 0,
      created_at: "x",
      updated_at: "x",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return response({ id: "user-1" });
      if (url.endsWith("/rpc/demo_get_or_create_account")) return response([accountRow]);
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await handleDemoRequest(context("order", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "order-test-2" },
      body: JSON.stringify({
        symbol: "BTCUSDT", side: "INVALID", type: "MARKET", marginMode: "CROSS",
        leverage: 2, margin: 10,
      }),
    }));

    expect(result.status).toBe(400);
    expect(await result.json()).toEqual({ error: "INVALID_ORDER_SIDE" });
    vi.unstubAllGlobals();
  });

  it("migrates a valid local wallet only into an empty cloud account", async () => {
    const initial = createDemoFuturesAccount();
    const accountRow = { id: "account-1", user_id: "user-1", state: initial, state_version: 0, created_at: "x", updated_at: "x" };
    const committedRow = { ...accountRow, state_version: 1, updated_at: "y" };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return response({ id: "user-1" });
      if (url.endsWith("/rpc/demo_get_or_create_account")) return response([accountRow]);
      if (url.endsWith("/rpc/demo_commit_state")) {
        const payload = JSON.parse(String(init?.body)) as { p_expected_version?: number; p_event_type?: string };
        expect(payload.p_expected_version).toBe(0);
        expect(payload.p_event_type).toBe("ORDER");
        return response([committedRow]);
      }
      throw new Error(`Unexpected request ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await handleDemoRequest(context("sync", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "sync-test-1" },
      body: JSON.stringify({ expectedVersion: 0, state: initial }),
    }));

    expect(result.status).toBe(200);
    expect((await result.json() as { migrated?: boolean }).migrated).toBe(true);
    vi.unstubAllGlobals();
  });
});
