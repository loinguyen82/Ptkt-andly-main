import { afterEach, describe, expect, it, vi } from "vitest";
import {
  handleNetlifySidekickAnalyze,
  handler,
} from "./sidekick-analyze";
import { SIDEKICK_MAX_REQUEST_BODY_BYTES, SIDEKICK_RATE_LIMIT_MAX_REQUESTS } from "../../src/sidekick/config";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Netlify Sidekick analyze boundary", () => {
  it("rejects cross-origin requests before invoking the shared provider handler", async () => {
    const analyze = vi.fn();
    const result = await handleNetlifySidekickAnalyze({
      rawUrl: "https://dashboard.example.net/api/sidekick/analyze",
      httpMethod: "POST",
      headers: {
        Origin: "https://untrusted.example",
        "Content-Type": "application/json",
      },
      body: "{}",
    }, analyze);

    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body)).toEqual({ error: "CROSS_ORIGIN_REQUEST_DENIED" });
    expect(analyze).not.toHaveBeenCalled();
  });

  it("requires JSON for POST requests before invoking the shared provider handler", async () => {
    const analyze = vi.fn();
    const result = await handleNetlifySidekickAnalyze({
      rawUrl: "https://dashboard.example.net/api/sidekick/analyze",
      httpMethod: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    }, analyze);

    expect(result.statusCode).toBe(415);
    expect(JSON.parse(result.body)).toEqual({ error: "UNSUPPORTED_MEDIA_TYPE" });
    expect(analyze).not.toHaveBeenCalled();
  });

  it("rejects oversized declared and buffered bodies before handing them to the provider handler", async () => {
    const analyze = vi.fn();
    const declared = await handleNetlifySidekickAnalyze({
      rawUrl: "https://dashboard.example.net/api/sidekick/analyze",
      httpMethod: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(SIDEKICK_MAX_REQUEST_BODY_BYTES + 1),
      },
      body: "{}",
    }, analyze);
    const buffered = await handleNetlifySidekickAnalyze({
      rawUrl: "https://dashboard.example.net/api/sidekick/analyze",
      httpMethod: "POST",
      headers: { "Content-Type": "application/json" },
      body: String.fromCodePoint(0x20ac).repeat(Math.floor(SIDEKICK_MAX_REQUEST_BODY_BYTES / 3) + 1),
    }, analyze);

    expect(declared.statusCode).toBe(413);
    expect(JSON.parse(declared.body)).toEqual({ error: "PAYLOAD_TOO_LARGE" });
    expect(buffered.statusCode).toBe(413);
    expect(JSON.parse(buffered.body)).toEqual({ error: "PAYLOAD_TOO_LARGE" });
    expect(analyze).not.toHaveBeenCalled();
  });

  it("uses a stable anonymous identifier when X-Forwarded-For is absent", async () => {
    vi.stubEnv("VIETAPI_API_KEY", "sk-netlify-test");
    const analyze = vi.fn().mockResolvedValue({ status: 400, body: { error: "INVALID_REQUEST" } });
    await handleNetlifySidekickAnalyze({
      httpMethod: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }, analyze);
    expect(analyze).toHaveBeenCalledWith(expect.objectContaining({
      clientIdentifier: "anonymous:/api/sidekick/analyze",
    }));

    for (let index = 0; index < SIDEKICK_RATE_LIMIT_MAX_REQUESTS; index += 1) {
      const result = await handler({
        httpMethod: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(result.statusCode).toBe(400);
    }

    const limited = await handler({
      httpMethod: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(limited.statusCode).toBe(429);
    expect(JSON.parse(limited.body)).toEqual({ error: "SIDEKICK_RATE_LIMITED" });
  });
});
