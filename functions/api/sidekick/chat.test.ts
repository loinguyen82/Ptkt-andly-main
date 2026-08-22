import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "./chat";

const invoke = (request: Request, environmentKey?: string) => onRequest({
  request,
  env: { VIETAPI_API_KEY: environmentKey },
});

describe("Cloudflare Sidekick chat function", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses the shared JSON boundary and reaches the chat validator", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/chat",
      {
        method: "POST",
        headers: {
          Origin: "https://example.pages.dev",
          "Content-Type": "application/json; charset=utf-8",
          "X-Sidekick-Provider-Key": "sk-session-secret",
        },
        body: JSON.stringify({ model: "deepseek-v4-flash" }),
      },
    ));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "INVALID_REQUEST" });
    expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("does not accept GET requests or consume the configured provider key", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/chat",
      { method: "GET" },
    ), "sk-server-secret");

    expect(response.status).toBe(405);
    expect(await response.json()).toEqual({ error: "METHOD_NOT_ALLOWED" });
    expect(providerFetch).not.toHaveBeenCalled();
  });
});
