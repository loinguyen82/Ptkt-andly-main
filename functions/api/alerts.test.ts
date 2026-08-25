import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "./alerts";

const env = { SUPABASE_URL: "https://project.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_test" };
const NOW = new Date("2026-08-25T00:00:00.000Z");
const rule = { symbol: "BTCUSDT", timeframe: "4H", conditions: [{ field: "CLOSE", operator: ">", value: 70_000 }], trigger: "bar_close" };

function request(method = "GET", body?: unknown): Request {
  return new Request("https://app.test/api/alerts", {
    method,
    headers: { Authorization: "Bearer access-token", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("persistent alerts API", () => {
  it("sweeps expired open alerts before listing only the authenticated user's non-deleted rows", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : undefined });
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      if (init?.method === "PATCH") return new Response("");
      expect(url).toContain("owner_id=eq.user-1");
      expect(url).toContain("status=neq.DELETED");
      expect(url).toContain("expires_at");
      return new Response(JSON.stringify([{ id: "a1", name: "BTC alert", status: "EXPIRED", expires_at: "2026-08-24T00:00:00.000Z", definition: {} }]));
    }));

    const response = await onRequest({ env, request: request() });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ alerts: [{ id: "a1", name: "BTC alert", status: "EXPIRED", expires_at: "2026-08-24T00:00:00.000Z", definition: {} }] });

    const sweep = calls.find((call) => call.method === "PATCH");
    expect(sweep?.url).toContain("owner_id=eq.user-1");
    expect(sweep?.url).toContain("status=in.(ACTIVE,PAUSED)");
    expect(sweep?.url).toContain("expires_at=lte.2026-08-25T00%3A00%3A00.000Z");
    expect(JSON.parse(sweep?.body ?? "{}" )).toEqual({ status: "EXPIRED" });
  });

  it("validates and persists a confirmed bar-close rule with a 30-day default calendar expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    let inserted: Record<string, unknown> | undefined;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      if (url.includes("sidekick_get_or_create_workspace")) return new Response(JSON.stringify("workspace-1"));
      if (url.endsWith("/rest/v1/alerts")) {
        inserted = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify([{ id: "alert-1", status: "ACTIVE", expires_at: inserted.expires_at }]), { status: 201 });
      }
      throw new Error(`Unexpected URL ${url}`);
    }));

    const response = await onRequest({ env, request: request("POST", { definition: rule }) });
    expect(response.status).toBe(201);
    expect(inserted).toMatchObject({
      owner_id: "user-1",
      workspace_id: "workspace-1",
      status: "ACTIVE",
      expires_at: "2026-09-24T00:00:00.000Z",
    });
    expect(inserted).not.toHaveProperty("trigger_limit");
  });

  it("accepts an explicit future expiry but rejects past or over-one-year expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    let insertedExpiry: unknown;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      if (url.includes("sidekick_get_or_create_workspace")) return new Response(JSON.stringify("workspace-1"));
      if (url.endsWith("/rest/v1/alerts")) {
        insertedExpiry = (JSON.parse(String(init?.body ?? "{}")) as { expires_at?: unknown }).expires_at;
        return new Response(JSON.stringify([{ id: "alert-1", status: "ACTIVE", expires_at: insertedExpiry }]), { status: 201 });
      }
      throw new Error(`Unexpected URL ${url}`);
    }));

    const future = "2026-09-01T12:00:00.000Z";
    const accepted = await onRequest({ env, request: request("POST", { definition: rule, expiresAt: future }) });
    expect(accepted.status).toBe(201);
    expect(insertedExpiry).toBe(future);

    const past = await onRequest({ env, request: request("POST", { definition: rule, expiresAt: "2026-08-24T23:59:59.000Z" }) });
    expect(past.status).toBe(400);
    expect(await past.json()).toEqual({ error: "INVALID_ALERT_EXPIRY" });

    const tooFar = await onRequest({ env, request: request("POST", { definition: rule, expiresAt: "2027-08-26T00:00:00.000Z" }) });
    expect(tooFar.status).toBe(400);
    expect(await tooFar.json()).toEqual({ error: "ALERT_EXPIRY_TOO_FAR" });
  });

  it("does not reactivate an expired or missing alert", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    let patchUrl = "";
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "user-1" }));
      if (init?.method === "PATCH") {
        patchUrl = url;
        return new Response(JSON.stringify([]));
      }
      throw new Error(`Unexpected URL ${url}`);
    }));

    const response = await onRequest({ env, request: request("PATCH", { id: "12345678-1234-1234-1234-123456789abc", status: "ACTIVE" }) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "ALERT_EXPIRED_OR_NOT_FOUND" });
    expect(patchUrl).toContain("owner_id=eq.user-1");
    expect(patchUrl).toContain("expires_at=gt.2026-08-25T00%3A00%3A00.000Z");
  });
});
