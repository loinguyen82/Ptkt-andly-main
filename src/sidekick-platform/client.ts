import { knownSupabaseAccessToken, restoredSupabaseAccessToken } from "@/backend/supabaseClient";
import type {
  SidekickChatRequest,
  SidekickActionDecision,
  SidekickActionStatus,
  SidekickActionPreview,
  SidekickRunCreated,
  SidekickStreamEvent,
  SidekickStructuredResponse,
} from "./types";

const MAX_RESPONSE_BYTES = 512 * 1024;
export const SIDEKICK_AI_CHAT_PATH = "/api/ai/chat";

export class SidekickAiApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = "SidekickAiApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function accessHeaders(): Promise<HeadersInit> {
  const token = knownSupabaseAccessToken() ?? await restoredSupabaseAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseJsonResponse(response: Response): Promise<unknown> {
  const contentLength = response.headers.get("content-length");
  if (contentLength && /^\d+$/u.test(contentLength) && Number(contentLength) > MAX_RESPONSE_BYTES) {
    throw new SidekickAiApiError("AI response exceeded the size limit", 502, "AI_RESPONSE_TOO_LARGE");
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
    throw new SidekickAiApiError("AI response exceeded the size limit", 502, "AI_RESPONSE_TOO_LARGE");
  }
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new SidekickAiApiError("AI returned an unreadable response", response.status, "AI_INVALID_RESPONSE");
  }
}

function errorFromResponse(response: Response, body: unknown): SidekickAiApiError {
  const code = isRecord(body) && typeof body.error === "string" ? body.error : undefined;
  return new SidekickAiApiError(code ?? `AI request failed (${response.status})`, response.status, code);
}

function isRunCreated(value: unknown): value is SidekickRunCreated {
  return isRecord(value)
    && value.version === "1.0.0"
    && typeof value.runId === "string"
    && typeof value.conversationId === "string"
    && (value.status === "QUEUED" || value.status === "COMPLETED" || value.status === "FAILED")
    && typeof value.streamUrl === "string";
}

export async function createSidekickAiRun(
  request: SidekickChatRequest,
  signal?: AbortSignal,
): Promise<SidekickRunCreated> {
  let response: Response;
  try {
    response = await fetch(SIDEKICK_AI_CHAT_PATH, {
      method: "POST",
      signal,
      cache: "no-store",
      credentials: "same-origin",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", ...(await accessHeaders()) },
      body: JSON.stringify(request),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SidekickAiApiError("Không thể kết nối AI Sidekick.", 0, "AI_API_UNAVAILABLE");
  }
  const body = await parseJsonResponse(response);
  if (!response.ok) throw errorFromResponse(response, body);
  if (!isRunCreated(body)) throw new SidekickAiApiError("AI chưa trả về run hợp lệ.", response.status, "AI_INVALID_RESPONSE");
  return body;
}

export interface SidekickAiActionDecisionResponse {
  runId: string;
  action: SidekickActionPreview;
  status: SidekickActionStatus;
}

export async function decideSidekickAiAction(
  runId: string,
  actionId: string,
  decision: SidekickActionDecision,
  signal?: AbortSignal,
): Promise<SidekickAiActionDecisionResponse> {
  const path = `/api/ai/runs/${encodeURIComponent(runId)}/actions/${encodeURIComponent(actionId)}/${decision === "CONFIRM" ? "confirm" : "reject"}`;
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      signal,
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(await accessHeaders()) },
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SidekickAiApiError("Không thể xác nhận thao tác AI.", 0, "AI_ACTION_UNAVAILABLE");
  }
  const body = await parseJsonResponse(response);
  if (!response.ok) throw errorFromResponse(response, body);
  if (!isRecord(body) || typeof body.runId !== "string" || !isRecord(body.action) || typeof body.status !== "string") {
    throw new SidekickAiApiError("AI trả về quyết định thao tác không hợp lệ.", response.status, "AI_INVALID_RESPONSE");
  }
  return body as unknown as SidekickAiActionDecisionResponse;
}

function parseEventBlock(block: string): { id?: number; event: string; data: unknown } | null {
  const lines = block.split(/\r?\n/u);
  let id: number | undefined;
  let event = "message";
  const data: string[] = [];
  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator >= 0 ? line.slice(0, separator) : line;
    const value = separator >= 0 ? line.slice(separator + 1).replace(/^ /u, "") : "";
    if (field === "id" && /^\d+$/u.test(value)) id = Number(value);
    else if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  if (data.length === 0) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(data.join("\n")) as unknown; } catch { throw new SidekickAiApiError("AI stream returned invalid data", 502, "AI_INVALID_STREAM"); }
  return { id, event, data: parsed };
}

function isStructuredResponse(value: unknown): value is SidekickStructuredResponse {
  return isRecord(value)
    && value.schemaVersion === "1.0"
    && typeof value.summary === "string"
    && Array.isArray(value.sections)
    && Array.isArray(value.evidence)
    && Array.isArray(value.actions)
    && Array.isArray(value.warnings);
}

export interface SidekickAiStreamHandlers {
  onEvent?: (event: SidekickStreamEvent) => void;
  onDelta?: (delta: string) => void;
  onAction?: (action: SidekickStructuredResponse["actions"][number]) => void;
}

export async function streamSidekickAiRun(
  streamUrl: string,
  handlers: SidekickAiStreamHandlers = {},
  signal?: AbortSignal,
): Promise<SidekickStructuredResponse> {
  let response: Response;
  try {
    response = await fetch(streamUrl, {
      method: "GET",
      signal,
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "text/event-stream", ...(await accessHeaders()) },
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SidekickAiApiError("Không thể mở luồng phản hồi AI.", 0, "AI_STREAM_UNAVAILABLE");
  }
  if (!response.ok) throw errorFromResponse(response, await parseJsonResponse(response));
  if (!response.body) throw new SidekickAiApiError("AI không mở được luồng phản hồi.", response.status, "AI_STREAM_UNAVAILABLE");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed: SidekickStructuredResponse | undefined;
  try {
    while (true) {
      const chunk = await reader.read();
      buffer += decoder.decode(chunk.value ?? new Uint8Array(), { stream: !chunk.done });
      const blocks = buffer.split(/\r?\n\r?\n/u);
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const parsed = parseEventBlock(block);
        if (!parsed) continue;
        const event = { event: parsed.event, data: parsed.data } as SidekickStreamEvent;
        handlers.onEvent?.(event);
        if (parsed.event === "ai.text.delta" && isRecord(parsed.data) && typeof parsed.data.delta === "string") handlers.onDelta?.(parsed.data.delta);
        if (parsed.event === "ai.action.preview" && isRecord(parsed.data) && isRecord(parsed.data.action)) handlers.onAction?.(parsed.data.action as unknown as SidekickStructuredResponse["actions"][number]);
        if (parsed.event === "ai.run.completed" && isRecord(parsed.data) && isStructuredResponse(parsed.data.response)) completed = parsed.data.response;
        if (parsed.event === "ai.run.failed") {
          const code = isRecord(parsed.data) && typeof parsed.data.code === "string" ? parsed.data.code : "AI_RUN_FAILED";
          throw new SidekickAiApiError(code, 502, code);
        }
      }
      if (chunk.done) break;
    }
    if (buffer.trim()) {
      const parsed = parseEventBlock(buffer);
      if (parsed?.event === "ai.run.completed" && isRecord(parsed.data) && isStructuredResponse(parsed.data.response)) completed = parsed.data.response;
    }
  } finally {
    reader.releaseLock();
  }
  if (!completed) throw new SidekickAiApiError("AI kết thúc nhưng chưa có câu trả lời có cấu trúc.", 502, "AI_INCOMPLETE_RUN");
  return completed;
}
