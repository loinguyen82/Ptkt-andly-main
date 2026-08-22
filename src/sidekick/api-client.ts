import { SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES } from "./config";
import { isSidekickModelId, type SidekickModelId } from "./model-catalog";
import { knownSupabaseAccessToken, restoredSupabaseAccessToken } from "@/backend/supabaseClient";

export const SIDEKICK_ANALYZE_PATH = "/api/sidekick/analyze";
export const SIDEKICK_CHAT_PATH = "/api/sidekick/chat";
export const SIDEKICK_CONNECTION_PATH = "/api/sidekick/connection";

export class SidekickApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "SidekickApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function secureProviderKeyTransport(): boolean {
  if (typeof window === "undefined") return true;
  return window.location.protocol === "https:"
    || window.location.hostname === "localhost"
    || window.location.hostname === "127.0.0.1";
}

async function boundedResponseText(response: Response): Promise<string> {
  const declaredLength = response.headers?.get?.("content-length");
  if (declaredLength && /^\d+$/u.test(declaredLength) && Number(declaredLength) > SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw new SidekickApiError("Sidekick response exceeded the size limit", 502, "INVALID_PROVIDER_RESPONSE");
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > SIDEKICK_PROVIDER_MAX_RESPONSE_BYTES) {
    throw new SidekickApiError("Sidekick response exceeded the size limit", 502, "INVALID_PROVIDER_RESPONSE");
  }
  return text;
}

export async function postSidekickApi(
  path: typeof SIDEKICK_ANALYZE_PATH | typeof SIDEKICK_CHAT_PATH | typeof SIDEKICK_CONNECTION_PATH,
  payload: unknown,
  providerKey: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const normalizedKey = providerKey.trim();
  if (normalizedKey && !secureProviderKeyTransport()) {
    throw new SidekickApiError("API key chỉ có thể gửi qua HTTPS.", 0, "INSECURE_PROVIDER_KEY_TRANSPORT");
  }

  let response: Response;
  try {
    const accessToken = normalizedKey
      ? null
      : knownSupabaseAccessToken() ?? await restoredSupabaseAccessToken();
    response = await fetch(path, {
      method: "POST",
      signal,
      cache: "no-store",
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
      headers: {
        "Content-Type": "application/json",
        ...(normalizedKey ? { "X-Sidekick-Provider-Key": normalizedKey } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SidekickApiError("Không thể kết nối API Sidekick cùng origin.", 0, "SIDEKICK_API_UNAVAILABLE");
  }

  const text = await boundedResponseText(response);
  let parsed: unknown;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      throw new SidekickApiError("Sidekick trả về dữ liệu chưa đọc được.", response.status, "INVALID_PROVIDER_RESPONSE");
    }
  }
  if (!response.ok) {
    const code = isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : undefined;
    throw new SidekickApiError(code ?? `Sidekick request failed (${response.status})`, response.status, code);
  }
  return parsed;
}

export interface SidekickChatApiResponse {
  status: "SUCCESS";
  model: SidekickModelId;
  snapshotId: string;
  marketFingerprint: string;
  projectionId: string | null;
  content: string;
  reasoningObserved: boolean;
}

export function isSidekickChatApiResponse(value: unknown): value is SidekickChatApiResponse {
  return isRecord(value)
    && value.status === "SUCCESS"
    && isSidekickModelId(value.model)
    && typeof value.snapshotId === "string"
    && typeof value.marketFingerprint === "string"
    && (value.projectionId === null || typeof value.projectionId === "string")
    && typeof value.content === "string"
    && Boolean(value.content.trim())
    && typeof value.reasoningObserved === "boolean";
}

export interface SidekickConnectionResponse {
  ok: true;
  model: SidekickModelId;
  validatedModel?: SidekickModelId;
  selectedModelAvailable?: boolean;
}

export function isSidekickConnectionResponse(value: unknown, model: SidekickModelId): value is SidekickConnectionResponse {
  return isRecord(value)
    && value.ok === true
    && value.model === model
    && (value.validatedModel === undefined || isSidekickModelId(value.validatedModel))
    && (value.selectedModelAvailable === undefined || typeof value.selectedModelAvailable === "boolean");
}
