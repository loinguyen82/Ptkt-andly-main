// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES } from "./config";
import {
  postSidekickApi,
  SIDEKICK_CHAT_PATH,
  SIDEKICK_CONNECTION_PATH,
  SidekickApiError,
} from "./api-client";

describe("Sidekick browser API client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends a session key only to the fixed same-origin endpoint", async () => {
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ ok: true, model: "deepseek-v4-flash" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchSpy);

    await expect(postSidekickApi(
      SIDEKICK_CONNECTION_PATH,
      { model: "deepseek-v4-flash" },
      "  sk-session-only  ",
    )).resolves.toEqual({ ok: true, model: "deepseek-v4-flash" });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toBe("/api/sidekick/connection");
    expect(fetchSpy.mock.calls[0][0]).not.toContain("api.vietapi.tech");
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
      headers: {
        "Content-Type": "application/json",
        "X-Sidekick-Provider-Key": "sk-session-only",
      },
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({ model: "deepseek-v4-flash" });
  });

  it("preserves a structured proxy error code for actionable UI messages", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(
      JSON.stringify({ error: "INVALID_PROVIDER_KEY" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    )));

    try {
      await postSidekickApi(SIDEKICK_CHAT_PATH, { question: "test" }, "sk-rejected");
      throw new Error("Expected Sidekick API failure");
    } catch (error) {
      expect(error).toBeInstanceOf(SidekickApiError);
      expect(error).toMatchObject({ status: 401, code: "INVALID_PROVIDER_KEY" });
    }
  });

  it("maps a same-origin network failure instead of exposing the provider transport error", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("browser network detail")));

    await expect(postSidekickApi(SIDEKICK_CHAT_PATH, {}, "sk-session")).rejects.toMatchObject({
      status: 0,
      code: "SIDEKICK_API_UNAVAILABLE",
    });
  });

  it("rejects an oversized proxy response before parsing it", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(body, {
      status: 200,
      headers: { "Content-Length": String(SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES + 1) },
    })));

    await expect(postSidekickApi(SIDEKICK_CHAT_PATH, {}, "sk-session")).rejects.toMatchObject({
      status: 502,
      code: "INVALID_PROVIDER_RESPONSE",
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
