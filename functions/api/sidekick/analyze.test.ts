import { describe, expect, it } from "vitest";
import { SIDEKICK_MAX_REQUEST_BODY_BYTES, SIDEKICK_RATE_LIMIT_MAX_REQUESTS } from "../../../src/sidekick/config";
import { onRequest } from "./analyze";

const invoke = (request: Request, environmentKey?: string) => onRequest({
  request,
  env: { VIETAPI_API_KEY: environmentKey },
});

describe("Cloudflare Sidekick analyze function", () => {
  it("handles preflight requests with the production response headers", async () => {
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      { method: "OPTIONS" },
    ));

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await response.text()).toBe("");
  });

  it("allows only an explicitly matching request origin", async () => {
    const sameOrigin = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      { method: "OPTIONS", headers: { Origin: "https://example.pages.dev" } },
    ));
    const crossOrigin = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      { method: "OPTIONS", headers: { Origin: "https://untrusted.example" } },
    ));

    expect(sameOrigin.headers.get("Access-Control-Allow-Origin")).toBe("https://example.pages.dev");
    expect(crossOrigin.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(crossOrigin.status).toBe(403);
    expect(await crossOrigin.json()).toEqual({ error: "CROSS_ORIGIN_REQUEST_DENIED" });
  });

  it("rejects a cross-origin POST before it can consume the server provider key", async () => {
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      {
        method: "POST",
        headers: { Origin: "https://untrusted.example", "Content-Type": "application/json" },
        body: "{}",
      },
    ), "sk-server-secret");

    const responseText = await response.text();
    expect(response.status).toBe(403);
    expect(JSON.parse(responseText)).toEqual({ error: "CROSS_ORIGIN_REQUEST_DENIED" });
    expect(responseText).not.toContain("sk-server-secret");
  });

  it("requires a JSON media type for POST requests", async () => {
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" },
    ), "sk-environment");

    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: "UNSUPPORTED_MEDIA_TYPE" });
  });

  it("rejects a declared oversized body before reading or parsing it", async () => {
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(SIDEKICK_MAX_REQUEST_BODY_BYTES + 1),
        },
        body: "{}",
      },
    ), "sk-environment");

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "PAYLOAD_TOO_LARGE" });
  });

  it("stops before handler/provider work when the client request is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: controller.signal,
      },
    ), "sk-environment");

    expect(response.status).toBe(499);
    expect(await response.json()).toEqual({ error: "REQUEST_ABORTED" });
  });

  it("returns a clear configuration response when no user or environment key exists", async () => {
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      },
    ));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "SIDEKICK_PROVIDER_NOT_CONFIGURED",
    });
  });

  it("forwards the saved user key header into the shared validator", async () => {
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/analyze",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sidekick-Provider-Key": "not-a-provider-key",
        },
        body: "{}",
      },
    ));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "INVALID_PROVIDER_KEY" });
  });

  it("rate-limits an edge request even when Cloudflare did not provide an IP", async () => {
    const requestUrl = "https://example.pages.dev/api/sidekick/analyze/anonymous-rate-limit";
    for (let index = 0; index < SIDEKICK_RATE_LIMIT_MAX_REQUESTS; index += 1) {
      const response = await invoke(new Request(
        requestUrl,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      ), "sk-environment");
      expect(response.status).toBe(400);
    }

    const limited = await invoke(new Request(
      requestUrl,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
    ), "sk-environment");
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "SIDEKICK_RATE_LIMITED" });
  });
});
