import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "./connection";

const invoke = (request: Request, environmentKey?: string) => onRequest({
  request,
  env: { VIETAPI_API_KEY: environmentKey },
});

describe("Cloudflare Sidekick connection function", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("rejects cross-origin key checks before contacting the provider", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/connection",
      {
        method: "POST",
        headers: {
          Origin: "https://untrusted.example",
          "Content-Type": "application/json",
          "X-Sidekick-Provider-Key": "sk-session-secret",
        },
        body: "{}",
      },
    ));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "CROSS_ORIGIN_REQUEST_DENIED" });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("forwards a same-origin key to VietAPI only on the server", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ choices: [{ message: { content: "OK" } }] }),
      { status: 200 },
    ));
    vi.stubGlobal("fetch", providerFetch);
    const response = await invoke(new Request(
      "https://example.pages.dev/api/sidekick/connection",
      {
        method: "POST",
        headers: {
          Origin: "https://example.pages.dev",
          "Content-Type": "application/json",
          "X-Sidekick-Provider-Key": "sk-session-secret",
        },
        body: JSON.stringify({ model: "deepseek-v4-flash" }),
      },
    ));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, model: "deepseek-v4-flash" });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://example.pages.dev");
    expect(providerFetch.mock.calls[0][1]?.headers).toEqual({
      Authorization: "Bearer sk-session-secret",
      "Content-Type": "application/json",
    });
  });
});
