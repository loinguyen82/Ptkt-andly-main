import { afterEach, describe, expect, it, vi } from "vitest";
import { handleSidekickConnection } from "./connection-handler";

function providerAnswer(content = "OK"): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Sidekick connection boundary", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("checks the selected model server-side with the request-scoped key", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(providerAnswer());
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickConnection({
      method: "POST",
      providerKeyHeader: "sk-session-connection",
      clientIdentifier: "connection-success",
      body: JSON.stringify({ model: "claude-sonnet-5" }),
    });

    expect(result).toEqual({ status: 200, body: { ok: true, model: "claude-sonnet-5" } });
    expect(providerFetch).toHaveBeenCalledTimes(1);
    expect(providerFetch.mock.calls[0][1]?.headers).toEqual({
      Authorization: "Bearer sk-session-connection",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(providerFetch.mock.calls[0][1]?.body)).model).toBe("claude-sonnet-5");
    expect(JSON.parse(String(providerFetch.mock.calls[0][1]?.body)).stream).toBeUndefined();
  });

  it("accepts harmless punctuation or markdown around the OK acknowledgement", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(providerAnswer("**OK.**")));
    await expect(handleSidekickConnection({
      method: "POST",
      providerKeyHeader: "sk-valid-markdown-ok",
      clientIdentifier: "connection-markdown-ok",
      body: JSON.stringify({ model: "deepseek-v4-flash" }),
    })).resolves.toEqual({ status: 200, body: { ok: true, model: "deepseek-v4-flash" } });
  });

  it("rejects unsupported models before contacting VietAPI", async () => {
    const providerFetch = vi.fn();
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickConnection({
      method: "POST",
      environmentKey: "sk-server-test",
      clientIdentifier: "connection-invalid-model",
      body: JSON.stringify({ model: "invented-model" }),
    });

    expect(result).toEqual({ status: 400, body: { error: "INVALID_REQUEST" } });
    expect(providerFetch).not.toHaveBeenCalled();
  });

  it("maps a provider authentication failure without exposing its response body", async () => {
    const providerFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("secret provider detail", { status: 401 }));
    vi.stubGlobal("fetch", providerFetch);

    const result = await handleSidekickConnection({
      method: "POST",
      providerKeyHeader: "sk-rejected-test",
      clientIdentifier: "connection-rejected",
      body: "{}",
    });

    expect(result).toEqual({ status: 401, body: { error: "INVALID_PROVIDER_KEY" } });
    expect(JSON.stringify(result)).not.toContain("secret provider detail");
  });

  it("does not misreport a model permission failure as an invalid key", async () => {
    const providerFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("forbidden model route", { status: 403 }))
      .mockResolvedValueOnce(providerAnswer());

    const result = await handleSidekickConnection({
      method: "POST",
      providerKeyHeader: "sk-valid-limited-model-key",
      providerFetch,
      clientIdentifier: "connection-model-permission",
      body: JSON.stringify({ model: "gpt-5.6-terra" }),
    });

    expect(result).toEqual({
      status: 200,
      body: {
        ok: true,
        model: "gpt-5.6-terra",
        validatedModel: "deepseek-v4-flash",
        selectedModelAvailable: false,
      },
    });
    expect(providerFetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(providerFetch.mock.calls[1][1]?.body)).model).toBe("deepseek-v4-flash");
  });

  it("checks the default route when a selected model reports 401", async () => {
    const providerFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("selected route auth", { status: 401 }))
      .mockResolvedValueOnce(providerAnswer());

    await expect(handleSidekickConnection({
      method: "POST",
      providerKeyHeader: "sk-valid-model-specific-auth",
      providerFetch,
      clientIdentifier: "connection-model-auth",
      body: JSON.stringify({ model: "gpt-5.6-terra" }),
    })).resolves.toEqual({
      status: 200,
      body: {
        ok: true,
        model: "gpt-5.6-terra",
        validatedModel: "deepseek-v4-flash",
        selectedModelAvailable: false,
      },
    });
  });

  it("does not accept an upstream model-route error as a successful connection", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(providerAnswer("[NVIDIA NIM Error 404]:")));

    await expect(handleSidekickConnection({
      method: "POST",
      providerKeyHeader: "sk-valid-route-test",
      clientIdentifier: "connection-model-route-error",
      body: JSON.stringify({ model: "deepseek-v4-pro" }),
    })).resolves.toEqual({ status: 502, body: { error: "SIDEKICK_MODEL_UNAVAILABLE" } });
  });

  it("requires the expected OK acknowledgement before confirming a key and model", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(providerAnswer("Maybe")));

    await expect(handleSidekickConnection({
      method: "POST",
      providerKeyHeader: "sk-valid-unexpected-answer",
      clientIdentifier: "connection-unexpected-answer",
      body: JSON.stringify({ model: "deepseek-v4-pro" }),
    })).resolves.toEqual({ status: 502, body: { error: "SIDEKICK_PROVIDER_UNAVAILABLE" } });
  });

  it("requires either a request-scoped key or a configured server key", async () => {
    vi.stubGlobal("fetch", vi.fn());

    await expect(handleSidekickConnection({
      method: "POST",
      clientIdentifier: "connection-no-key",
      body: "{}",
    })).resolves.toEqual({ status: 503, body: { error: "SIDEKICK_PROVIDER_NOT_CONFIGURED" } });
  });
});
