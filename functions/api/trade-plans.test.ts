import { describe, expect, it, vi } from "vitest";
import { onRequest } from "./trade-plans";

const env = { SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test" };
const event = {
  eventKey: "plan-event:00000001", planKey: "plan:00000001", snapshotId: "snapshot:1", symbol: "BTCUSDT", timeframe: "4H", asOfCloseTime: 1,
  state: "CONFIRMED", direction: "BULLISH", confidence: "Khá", targets: [],
};

function request(init: RequestInit = {}) {
  return new Request("https://app.test/api/trade-plans", { ...init, headers: { Authorization: "Bearer access-token", ...(init.headers ?? {}) } });
}

describe("trade plan history API", () => {
  it("requires Supabase authentication", async () => {
    const response = await onRequest({ env, request: new Request("https://app.test/api/trade-plans") });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "AUTH_REQUIRED" });
  });

  it("saves a validated event through the idempotent owner-scoped RPC", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      expect(url).toContain("/rpc/trade_plan_record_event");
      const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(payload.p_user_id).toBe("user-1");
      expect(payload.p_event_key).toBe(event.eventKey);
      return new Response(JSON.stringify([{ id: "row-1", created_at: "2026-08-15T00:00:00Z", payload: event }]));
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await onRequest({ env, request: request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event }) }) });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ event: { ...event, id: "row-1", createdAt: "2026-08-15T00:00:00Z" } });
    vi.unstubAllGlobals();
  });

  it("rejects bad payloads before an event can be written", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      throw new Error("RPC must not be called");
    });
    vi.stubGlobal("fetch", fetchMock);
    const response = await onRequest({ env, request: request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event: { ...event, symbol: "BTC/USDT" } }) }) });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "INVALID_PLAN_EVENT" });
    vi.unstubAllGlobals();
  });

  it("lists only the current owner's newest 30 events", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      expect(url).toContain("owner_id=eq.user-1");
      expect(url).toContain("limit=30");
      return new Response(JSON.stringify([{ id: "row-1", created_at: "2026-08-15T00:00:00Z", payload: event }]));
    }));
    const response = await onRequest({ env, request: request() });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ events: [{ ...event, id: "row-1", createdAt: "2026-08-15T00:00:00Z" }] });
    vi.unstubAllGlobals();
  });
});
