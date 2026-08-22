import {
  SIDEKICK_PROVIDER_BASE_URL,
  SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES,
  SIDEKICK_PROVIDER_MODEL,
  SIDEKICK_PROVIDER_TIMEOUT_MS,
} from "./config";
import { isSidekickModelId, type SidekickModelId } from "./model-catalog";
import { isValidProviderKey } from "./provider-key-storage";
import type { SidekickProvider } from "./types";

export interface SidekickChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface SidekickStreamCallbacks {
  onContent: (delta: string) => void;
  onReasoningActivity?: () => void;
}

export interface SidekickStreamResult {
  content: string;
  contentCharacters: number;
  reasoningObserved: boolean;
}

export class SidekickProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: "INVALID_PROVIDER_KEY" | "PROVIDER_RATE_LIMITED" | "PROVIDER_UNAVAILABLE" | "MODEL_UNAVAILABLE" | "INVALID_PROVIDER_RESPONSE",
  ) {
    super(message);
    this.name = "SidekickProviderError";
  }
}

const embeddedProviderError = /^\[([A-Za-z0-9][A-Za-z0-9 ._/-]{0,80})\s+Error\s+(\d{3})\]\s*:?(?:\s[\s\S]*)?$/iu;

function rejectEmbeddedProviderError(content: string): void {
  const match = content.trim().match(embeddedProviderError);
  if (!match) return;
  const upstreamStatus = Number(match[2]);
  throw new SidekickProviderError(
    upstreamStatus === 404 || upstreamStatus === 410
      ? "VietAPI model route is unavailable"
      : "VietAPI upstream provider is unavailable",
    502,
    upstreamStatus === 404 || upstreamStatus === 410 ? "MODEL_UNAVAILABLE" : "PROVIDER_UNAVAILABLE",
  );
}

function rejectProviderErrorEnvelope(payload: unknown): void {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
  const record = payload as Record<string, unknown>;
  const error = record.error;
  if (error === undefined) return;
  const details = error && typeof error === "object" && !Array.isArray(error)
    ? error as Record<string, unknown>
    : {};
  const statusValue = details.status ?? details.status_code ?? details.code;
  const upstreamStatus = typeof statusValue === "number"
    ? statusValue
    : typeof statusValue === "string" && /^\d{3}$/u.test(statusValue)
      ? Number(statusValue)
      : undefined;
  const classification = [details.code, details.type, details.status, details.message]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  const modelUnavailable = upstreamStatus === 404
    || upstreamStatus === 410
    || /model[_ -]?(?:not[_ -]?found|unavailable)|no[_ -]?route/iu.test(classification);
  const rateLimited = upstreamStatus === 429 || /rate[_ -]?limit/iu.test(classification);
  throw new SidekickProviderError(
    modelUnavailable ? "VietAPI model route is unavailable" : "VietAPI upstream provider is unavailable",
    rateLimited ? 429 : 502,
    modelUnavailable ? "MODEL_UNAVAILABLE" : rateLimited ? "PROVIDER_RATE_LIMITED" : "PROVIDER_UNAVAILABLE",
  );
}

class SidekickStreamCallbackError extends Error {
  constructor(readonly original: unknown) {
    super("Sidekick stream callback failed");
    this.name = "SidekickStreamCallbackError";
  }
}

function providerHttpError(status: number): SidekickProviderError {
  const code = status === 401
    ? "INVALID_PROVIDER_KEY" as const
    : status === 403 || status === 404 || status === 410
      ? "MODEL_UNAVAILABLE" as const
      : status === 429
      ? "PROVIDER_RATE_LIMITED" as const
      : "PROVIDER_UNAVAILABLE" as const;
  return new SidekickProviderError(`VietAPI request failed (${status})`, status, code);
}

function abortError(timedOut: boolean): SidekickProviderError {
  return new SidekickProviderError(
    timedOut ? "VietAPI request timed out" : "VietAPI request was aborted",
    timedOut ? 504 : 499,
    "PROVIDER_UNAVAILABLE",
  );
}

function cancelResponseBody(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}

async function readBoundedResponseText(
  response: Response,
  signal: AbortSignal,
): Promise<string> {
  const declaredLength = response.headers?.get?.("content-length");
  if (declaredLength && /^\d+$/u.test(declaredLength) && Number(declaredLength) > SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES) {
    cancelResponseBody(response);
    throw new SidekickProviderError("VietAPI response exceeded the size limit", 502, "INVALID_PROVIDER_RESPONSE");
  }

  if (!response.body?.getReader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES) {
      throw new SidekickProviderError("VietAPI response exceeded the size limit", 502, "INVALID_PROVIDER_RESPONSE");
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let byteLength = 0;
  let text = "";
  const abortReader = () => { void reader.cancel().catch(() => undefined); };
  if (signal.aborted) abortReader();
  else signal.addEventListener("abort", abortReader, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new SidekickProviderError("VietAPI response exceeded the size limit", 502, "INVALID_PROVIDER_RESPONSE");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    signal.removeEventListener("abort", abortReader);
    reader.releaseLock();
  }
}

export class VietApiSidekickProvider implements SidekickProvider {
  readonly model: SidekickModelId;
  private readonly apiKey: string;

  constructor(
    apiKey: string,
    private readonly fetcher: typeof fetch = fetch,
    model: SidekickModelId = SIDEKICK_PROVIDER_MODEL,
  ) {
    const normalizedKey = apiKey.trim();
    if (!isValidProviderKey(normalizedKey)) throw new Error("A valid VietAPI API key is required");
    if (!isSidekickModelId(model)) throw new Error("A supported VietAPI model is required");
    this.apiKey = normalizedKey;
    this.model = model;
  }

  private request(system: string, prompt: string, signal: AbortSignal) {
    return this.fetcher(`${SIDEKICK_PROVIDER_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
        temperature: 0,
      }),
      signal,
    });
  }

  private chatRequest(system: string, messages: readonly SidekickChatTurn[], signal: AbortSignal) {
    return this.fetcher(`${SIDEKICK_PROVIDER_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: "system", content: system }, ...messages],
        temperature: 0,
        stream: true,
      }),
      signal,
    });
  }

  async complete(system: string, prompt: string, signal?: AbortSignal): Promise<unknown> {
    if (signal?.aborted) throw abortError(false);
    const controller = new AbortController();
    let timedOut = false;
    const abortFromCaller = () => controller.abort();
    if (signal?.aborted) abortFromCaller();
    else signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SIDEKICK_PROVIDER_TIMEOUT_MS);

    let response: Awaited<ReturnType<typeof fetch>>;
    let responseText: string;
    try {
      // VietAPI routes several model families. Some routes keep the connection
      // open indefinitely when OpenAI's response_format extension is present,
      // even though the same model answers promptly when JSON is requested in
      // the prompt. Keep the transport payload portable across all model routes.
      response = await this.request(system, prompt, controller.signal);
      if (controller.signal.aborted) {
        cancelResponseBody(response);
        throw abortError(timedOut);
      }
      if (!response.ok) {
        cancelResponseBody(response);
        throw providerHttpError(response.status);
      }
      responseText = await readBoundedResponseText(response, controller.signal);
      if (controller.signal.aborted) throw abortError(timedOut);
    } catch (error) {
      if (controller.signal.aborted) throw abortError(timedOut);
      if (error instanceof SidekickProviderError) throw error;
      throw new SidekickProviderError(error instanceof Error ? "VietAPI network request failed" : "VietAPI provider unavailable", 502, "PROVIDER_UNAVAILABLE");
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromCaller);
    }

    if (!responseText.trim()) throw new SidekickProviderError("VietAPI returned an empty response", 502, "INVALID_PROVIDER_RESPONSE");

    let payload: unknown;
    try {
      payload = JSON.parse(responseText) as unknown;
    } catch {
      throw new SidekickProviderError("VietAPI returned invalid JSON", 502, "INVALID_PROVIDER_RESPONSE");
    }
    rejectProviderErrorEnvelope(payload);
    const choices = payload && typeof payload === "object" ? (payload as Record<string, unknown>).choices : undefined;
    const firstChoice = Array.isArray(choices) && choices[0] && typeof choices[0] === "object" ? choices[0] as Record<string, unknown> : undefined;
    const message = firstChoice?.message && typeof firstChoice.message === "object" ? firstChoice.message as Record<string, unknown> : undefined;
    const content = message?.content;
    if (typeof content !== "string" || !content.trim()) throw new SidekickProviderError("VietAPI response missing content", 502, "INVALID_PROVIDER_RESPONSE");
    rejectEmbeddedProviderError(content);
    const normalizedContent = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
    try {
      return JSON.parse(normalizedContent) as unknown;
    } catch {
      throw new SidekickProviderError("VietAPI returned invalid model JSON", 502, "INVALID_PROVIDER_RESPONSE");
    }
  }


  async checkConnection(signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) throw abortError(false);
    const controller = new AbortController();
    let timedOut = false;
    const abortFromCaller = () => controller.abort();
    signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SIDEKICK_PROVIDER_TIMEOUT_MS);

    try {
      const response = await this.request(
        "You are checking an API connection. Reply with exactly OK and nothing else.",
        "OK",
        controller.signal,
      );
      if (controller.signal.aborted) {
        cancelResponseBody(response);
        throw abortError(timedOut);
      }
      if (!response.ok) {
        cancelResponseBody(response);
        throw providerHttpError(response.status);
      }
      const responseText = await readBoundedResponseText(response, controller.signal);
      if (controller.signal.aborted) throw abortError(timedOut);
      let payload: unknown;
      try {
        payload = JSON.parse(responseText) as unknown;
      } catch {
        throw new SidekickProviderError("VietAPI returned invalid JSON", 502, "INVALID_PROVIDER_RESPONSE");
      }
      rejectProviderErrorEnvelope(payload);
      const choices = payload && typeof payload === "object" ? (payload as Record<string, unknown>).choices : undefined;
      const firstChoice = Array.isArray(choices) && choices[0] && typeof choices[0] === "object"
        ? choices[0] as Record<string, unknown>
        : undefined;
      const message = firstChoice?.message && typeof firstChoice.message === "object"
        ? firstChoice.message as Record<string, unknown>
        : undefined;
      if (typeof message?.content !== "string" || !message.content.trim()) {
        throw new SidekickProviderError("VietAPI response missing content", 502, "INVALID_PROVIDER_RESPONSE");
      }
      rejectEmbeddedProviderError(message.content);
      return message.content;
    } catch (error) {
      if (controller.signal.aborted) throw abortError(timedOut);
      if (error instanceof SidekickProviderError) throw error;
      throw new SidekickProviderError(
        error instanceof Error ? "VietAPI network request failed" : "VietAPI provider unavailable",
        502,
        "PROVIDER_UNAVAILABLE",
      );
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  async streamChat(
    system: string,
    messages: readonly SidekickChatTurn[],
    callbacks: SidekickStreamCallbacks,
    signal?: AbortSignal,
  ): Promise<SidekickStreamResult> {
    if (signal?.aborted) throw abortError(false);
    const controller = new AbortController();
    let timedOut = false;
    const abortFromCaller = () => controller.abort();
    if (signal?.aborted) abortFromCaller();
    else signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, SIDEKICK_PROVIDER_TIMEOUT_MS);

    let response: Awaited<ReturnType<typeof fetch>>;
    try {
      response = await this.chatRequest(system, messages, controller.signal);
      if (controller.signal.aborted) {
        cancelResponseBody(response);
        throw abortError(timedOut);
      }
      if (!response.ok) {
        cancelResponseBody(response);
        throw providerHttpError(response.status);
      }
      if (!response.body) throw new SidekickProviderError("VietAPI response cannot be streamed", 502, "INVALID_PROVIDER_RESPONSE");

      const decoder = new TextDecoder();
      const reader = response.body.getReader();
      let buffer = "";
      let rawBody = "";
      let content = "";
      const contentDeltas: string[] = [];
      let reasoningObserved = false;
      let receivedSseEvent = false;
      let doneMarker = false;
      let receivedBytes = 0;
      const abortReader = () => { void reader.cancel().catch(() => undefined); };
      controller.signal.addEventListener("abort", abortReader, { once: true });

      const acceptPayload = (payload: unknown) => {
        rejectProviderErrorEnvelope(payload);
        const choices = payload && typeof payload === "object" ? (payload as Record<string, unknown>).choices : undefined;
        const firstChoice = Array.isArray(choices) && choices[0] && typeof choices[0] === "object"
          ? choices[0] as Record<string, unknown>
          : undefined;
        if (typeof firstChoice?.finish_reason === "string" && /^(?:error|failed)$/iu.test(firstChoice.finish_reason)) {
          throw new SidekickProviderError("VietAPI stream ended with a provider error", 502, "PROVIDER_UNAVAILABLE");
        }
        const delta = firstChoice?.delta && typeof firstChoice.delta === "object"
          ? firstChoice.delta as Record<string, unknown>
          : undefined;
        const message = firstChoice?.message && typeof firstChoice.message === "object"
          ? firstChoice.message as Record<string, unknown>
          : undefined;
        const nextContent = typeof delta?.content === "string"
          ? delta.content
          : typeof message?.content === "string"
            ? message.content
            : "";
        if (nextContent) {
          content += nextContent;
          contentDeltas.push(nextContent);
        }
        const reasoningFields = delta ?? message;
        if (reasoningFields && ["reasoning_content", "reasoning", "thinking"].some((key) => typeof reasoningFields[key] === "string" && reasoningFields[key])) {
          reasoningObserved = true;
          try {
            callbacks.onReasoningActivity?.();
          } catch (error) {
            throw new SidekickStreamCallbackError(error);
          }
        }
      };

      const acceptSseLines = (flush: boolean) => {
        const lines = buffer.split(/\r?\n/);
        buffer = flush ? "" : lines.pop() ?? "";
        for (const originalLine of lines) {
          const line = originalLine.replace(/^\uFEFF/u, "");
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data) continue;
          receivedSseEvent = true;
          if (data === "[DONE]") {
            doneMarker = true;
            break;
          }
          let payload: unknown;
          try {
            payload = JSON.parse(data) as unknown;
          } catch {
            // Ignore a malformed provider event and keep consuming the stream.
            continue;
          }
          acceptPayload(payload);
        }
      };

      try {
        while (!doneMarker) {
          const { done, value } = await reader.read();
          if (done) break;
          receivedBytes += value.byteLength;
          if (receivedBytes > SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES) {
            throw new SidekickProviderError("VietAPI stream exceeded the size limit", 502, "INVALID_PROVIDER_RESPONSE");
          }
          const decoded = decoder.decode(value, { stream: true });
          buffer += decoded;
          if (!receivedSseEvent) rawBody += decoded;
          acceptSseLines(false);
          if (receivedSseEvent) rawBody = "";
        }
        if (!doneMarker) {
          const decoderTail = decoder.decode();
          buffer += decoderTail;
          if (!receivedSseEvent) rawBody += decoderTail;
          acceptSseLines(true);
          if (receivedSseEvent) rawBody = "";
        }
      } finally {
        controller.signal.removeEventListener("abort", abortReader);
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      if (controller.signal.aborted) throw abortError(timedOut);

      // A few OpenAI-compatible gateways ignore `stream: true` and return one
      // regular JSON response. Accept that without weakening the SSE path.
      if (!receivedSseEvent && rawBody.trim()) {
        let payload: unknown;
        try {
          payload = JSON.parse(rawBody) as unknown;
        } catch {
          throw new SidekickProviderError("VietAPI returned an invalid chat stream", 502, "INVALID_PROVIDER_RESPONSE");
        }
        acceptPayload(payload);
      }
      if (!content.trim()) throw new SidekickProviderError("VietAPI stream returned no answer", 502, "INVALID_PROVIDER_RESPONSE");
      rejectEmbeddedProviderError(content);
      for (const delta of contentDeltas) {
        try {
          callbacks.onContent(delta);
        } catch (error) {
          throw new SidekickStreamCallbackError(error);
        }
      }
      return { content, contentCharacters: content.length, reasoningObserved };
    } catch (error) {
      if (error instanceof SidekickStreamCallbackError) {
        if (error.original instanceof Error) throw error.original;
        throw new Error("Sidekick stream callback failed");
      }
      if (controller.signal.aborted) throw abortError(timedOut);
      if (error instanceof SidekickProviderError) throw error;
      throw new SidekickProviderError(error instanceof Error ? "VietAPI network request failed" : "VietAPI provider unavailable", 502, "PROVIDER_UNAVAILABLE");
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }
}
