import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES, SIDEKICK_PROVIDER_TIMEOUT_MS } from "./config";
import { SidekickProviderError, VietApiSidekickProvider } from "./provider";

describe("VietAPI Sidekick provider boundary", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("requests portable prompt-driven JSON and accepts a fenced JSON response", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({
      choices: [{ message: { content: "```json\n{\"ok\":true}\n```" } }],
    }), { status: 200 }));
    const provider = new VietApiSidekickProvider("sk-test", fetcher);

    await expect(provider.complete("system", "prompt")).resolves.toEqual({ ok: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body.response_format).toBeUndefined();
  });

  it("normalizes the key and rejects unsupported runtime configuration before fetch", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "{\"ok\":true}" } }],
    }), { status: 200 }));
    const provider = new VietApiSidekickProvider("  sk-trimmed  ", fetcher);

    await provider.complete("system", "prompt");
    expect((fetcher.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe("Bearer sk-trimmed");
    expect(() => new VietApiSidekickProvider("invalid", fetcher)).toThrow("valid VietAPI API key");
    expect(() => new VietApiSidekickProvider("sk-test", fetcher, "invented" as never)).toThrow("supported VietAPI model");
  });

  it("does not start an upstream request when the caller is already aborted", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const controller = new AbortController();
    controller.abort();

    await expect(new VietApiSidekickProvider("sk-test", fetcher).complete("system", "prompt", controller.signal)).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
      status: 499,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("cancels a pending non-stream response when the caller aborts", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { status: 200 }));
    const controller = new AbortController();
    const pending = new VietApiSidekickProvider("sk-test", fetcher).complete("system", "prompt", controller.signal);

    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE", status: 499 });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("aborts a provider request at the configured timeout", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    const provider = new VietApiSidekickProvider("sk-test", fetcher);
    const rejection = expect(provider.complete("system", "prompt")).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
      status: 504,
    });

    await vi.advanceTimersByTimeAsync(SIDEKICK_PROVIDER_TIMEOUT_MS);
    await rejection;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not copy provider response bodies into public errors", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("secret-provider-detail", { status: 429 }));
    const provider = new VietApiSidekickProvider("sk-test", fetcher);

    try {
      await provider.complete("system", "prompt");
      throw new Error("Expected provider failure");
    } catch (error) {
      expect(error).toBeInstanceOf(SidekickProviderError);
      expect((error as Error).message).not.toContain("secret-provider-detail");
    }
  });

  it("rejects an HTTP error without waiting for or retaining its response body", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status: 429 }));

    await expect(new VietApiSidekickProvider("sk-test", fetcher).complete("system", "prompt")).rejects.toMatchObject({
      code: "PROVIDER_RATE_LIMITED",
      status: 429,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("classifies a direct HTTP 404 as an unavailable model route", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }));

    await expect(new VietApiSidekickProvider("sk-test", fetcher, "deepseek-v4-pro").complete(
      "system",
      "prompt",
    )).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE", status: 404 });
  });

  it("bounds a declared provider response before reading it", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", {
      status: 200,
      headers: { "Content-Length": String(SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES + 1) },
    }));

    await expect(new VietApiSidekickProvider("sk-test", fetcher).complete("system", "prompt")).rejects.toMatchObject({
      code: "INVALID_PROVIDER_RESPONSE",
      status: 502,
    });
  });

  it("sends the selected VietAPI model in chat completions", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
    }), { status: 200 }));
    const provider = new VietApiSidekickProvider("sk-test", fetcher, "claude-sonnet-5");

    await provider.complete("system", "prompt");

    expect(provider.model).toBe("claude-sonnet-5");
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).model).toBe("claude-sonnet-5");
  });

  it("rejects an upstream model-route error returned as successful completion content", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "[NVIDIA NIM Error 404]:" } }],
    }), { status: 200 }));

    await expect(new VietApiSidekickProvider("sk-test", fetcher, "deepseek-v4-pro").complete(
      "system",
      "prompt",
    )).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE", status: 502 });
  });

  it("rejects an OpenAI-compatible error envelope returned with HTTP 200", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "model_not_found", status: 404, message: "provider detail must stay private" },
    }), { status: 200 }));

    await expect(new VietApiSidekickProvider("sk-test", fetcher, "deepseek-v4-pro").complete(
      "system",
      "prompt",
    )).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE", status: 502 });
  });

  it("classifies a model route error carried only in an envelope message", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      error: { message: "No route is available for this model" },
    }), { status: 200 }));

    await expect(new VietApiSidekickProvider("sk-test", fetcher, "deepseek-v4-pro").complete(
      "system",
      "prompt",
    )).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE", status: 502 });
  });

  it("streams answer deltas, observes reasoning activity, and never exposes reasoning text", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"role":"assistant","reasoning_content":"private thought"}}]}\n'));
        controller.enqueue(encoder.encode('\ndata: {"choices":[{"delta":{"content":"Kết luận: "}}]}\n\n'));
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"hãy chờ."}}]}\n\ndata: [DONE]\n\n'));
        controller.close();
      },
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    }));
    const provider = new VietApiSidekickProvider("sk-test", fetcher, "deepseek-v4-flash");
    const deltas: string[] = [];
    const onReasoningActivity = vi.fn();

    const result = await provider.streamChat(
      "grounded system",
      [{ role: "user", content: "Entry ở đâu?" }],
      { onContent: (delta) => deltas.push(delta), onReasoningActivity },
    );

    expect(deltas.join("")).toBe("Kết luận: hãy chờ.");
    expect(result).toEqual({ content: "Kết luận: hãy chờ.", contentCharacters: "Kết luận: hãy chờ.".length, reasoningObserved: true });
    expect(JSON.stringify(result)).not.toContain("private thought");
    expect(onReasoningActivity).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body.stream).toBe(true);
    expect(body.messages).toEqual([
      { role: "system", content: "grounded system" },
      { role: "user", content: "Entry ở đâu?" },
    ]);
  });

  it("rejects an upstream error streamed as assistant text without exposing it to callbacks", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode([
          'data: {"choices":[{"delta":{"content":"[NVIDIA NIM "}}]}',
          "",
          'data: {"choices":[{"delta":{"content":"Error 404]:"}}]}',
          "",
          "data: [DONE]",
          "",
        ].join("\n")));
        controller.close();
      },
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    }));
    const onContent = vi.fn();

    await expect(new VietApiSidekickProvider("sk-test", fetcher, "deepseek-v4-pro").streamChat(
      "system",
      [{ role: "user", content: "entry cho rút râu ở đâu" }],
      { onContent },
    )).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE", status: 502 });
    expect(onContent).not.toHaveBeenCalled();
  });

  it.each([
    ['data: {"error":{"code":"model_not_found","status":404}}\n\n', "MODEL_UNAVAILABLE"],
    ['data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"error"}]}\n\n', "PROVIDER_UNAVAILABLE"],
  ])("rejects provider failure events before releasing buffered content", async (event, code) => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(event));
        controller.close();
      },
    });
    const onContent = vi.fn();

    await expect(new VietApiSidekickProvider("sk-test", vi.fn<typeof fetch>().mockResolvedValue(new Response(stream))).streamChat(
      "system",
      [{ role: "user", content: "question" }],
      { onContent },
    )).rejects.toMatchObject({ code });
    expect(onContent).not.toHaveBeenCalled();
  });

  it("treats the SSE done marker as terminal and cancels the remaining stream", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode([
          'data: {"choices":[{"delta":{"content":"answer"}}]}',
          "",
          "data: [DONE]",
          "",
          'data: {"choices":[{"delta":{"content":"must-not-appear"}}]}',
          "",
        ].join("\n")));
      },
      cancel,
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { status: 200 }));
    const deltas: string[] = [];

    const result = await new VietApiSidekickProvider("sk-test", fetcher).streamChat(
      "system",
      [{ role: "user", content: "question" }],
      { onContent: (delta) => deltas.push(delta) },
    );

    expect(result.content).toBe("answer");
    expect(deltas).toEqual(["answer"]);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending stream when the caller aborts", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { status: 200 }));
    const controller = new AbortController();
    const pending = new VietApiSidekickProvider("sk-test", fetcher).streamChat(
      "system",
      [{ role: "user", content: "question" }],
      { onContent: vi.fn() },
      controller.signal,
    );

    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE", status: 499 });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("aborts a pending stream at the configured timeout", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { status: 200 }));
    const pending = new VietApiSidekickProvider("sk-test", fetcher).streamChat(
      "system",
      [{ role: "user", content: "question" }],
      { onContent: vi.fn() },
    );
    const rejection = expect(pending).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE", status: 504 });

    await vi.advanceTimersByTimeAsync(SIDEKICK_PROVIDER_TIMEOUT_MS);

    await rejection;
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("rejects a stream that exceeds the response byte budget", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES + 1));
        controller.close();
      },
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream, { status: 200 }));

    await expect(new VietApiSidekickProvider("sk-test", fetcher).streamChat(
      "system",
      [{ role: "user", content: "question" }],
      { onContent: vi.fn() },
    )).rejects.toMatchObject({ code: "INVALID_PROVIDER_RESPONSE", status: 502 });
  });
});
