import { describe, expect, it, vi } from "vitest";
import type { SidekickEndpointInput, SidekickEndpointResult } from "../../../src/sidekick/request-policy";
import type { SidekickGlobalRateLimitBinding } from "./global-rate-limit";
import { handleSidekickEndpointRequest, type SidekickPagesContext } from "./http";

function context(binding?: SidekickGlobalRateLimitBinding): SidekickPagesContext {
  return {
    request: new Request("https://example.pages.dev/api/sidekick/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }),
    env: { VIETAPI_API_KEY: "sk-environment", SIDEKICK_RATE_LIMITER: binding },
  };
}

function handler(result: SidekickEndpointResult = { status: 200, body: { ok: true } }) {
  return vi.fn<(input: SidekickEndpointInput) => Promise<SidekickEndpointResult>>().mockResolvedValue(result);
}

describe("Cloudflare Sidekick global rate-limit boundary", () => {
  it("uses a configured Durable Object limiter before reading the provider request", async () => {
    const fetch = vi.fn(async (request: Request) => {
      expect(request.url).toBe("https://sidekick-rate-limit.internal/consume");
      expect(await request.json()).toEqual({ key: "anonymous:/api/sidekick/analyze" });
      return new Response(null, { status: 204 });
    });
    const binding: SidekickGlobalRateLimitBinding = {
      idFromName: vi.fn(() => "sidekick-object-id"),
      get: vi.fn(() => ({ fetch })),
    };
    const endpointHandler = handler();

    const response = await handleSidekickEndpointRequest(context(binding), endpointHandler);

    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(binding.idFromName).toHaveBeenCalledWith("sidekick-provider");
    expect(endpointHandler).toHaveBeenCalledWith(expect.objectContaining({
      clientIdentifier: "anonymous:/api/sidekick/analyze",
      body: "{}",
    }));
  });

  it("does not invoke the provider handler after a global rate-limit denial", async () => {
    const binding: SidekickGlobalRateLimitBinding = {
      idFromName: () => "sidekick-object-id",
      get: () => ({ fetch: async () => new Response(null, { status: 429 }) }),
    };
    const endpointHandler = handler();

    const response = await handleSidekickEndpointRequest(context(binding), endpointHandler);

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "SIDEKICK_RATE_LIMITED" });
    expect(endpointHandler).not.toHaveBeenCalled();
  });

  it("fails closed when a configured global limiter cannot be reached", async () => {
    const binding: SidekickGlobalRateLimitBinding = {
      idFromName: () => "sidekick-object-id",
      get: () => ({ fetch: async () => new Response(null, { status: 503 }) }),
    };
    const endpointHandler = handler();

    const response = await handleSidekickEndpointRequest(context(binding), endpointHandler);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "SIDEKICK_RATE_LIMIT_UNAVAILABLE" });
    expect(endpointHandler).not.toHaveBeenCalled();
  });
});
