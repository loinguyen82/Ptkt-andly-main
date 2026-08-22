import {
  createAiRun,
  decideAiAction,
  getAiRun,
  normalizeSidekickContext,
  requestPath,
  streamAiRun,
  verifyUser,
  type AiPagesContext,
} from "./runtime";
import { SIDEKICK_PLATFORM_VERSION, type SidekickChatRequest } from "../../../src/sidekick-platform";
import { storedSidekickProviderKey } from "../sidekick/credential-backend";

const MAX_BODY_BYTES = 128 * 1024;

function json(body: unknown, status = 200, origin?: string): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Origin",
  });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, content-type, last-event-id");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function sameOrigin(request: Request): string | undefined {
  const origin = request.headers.get("origin");
  if (!origin) return undefined;
  return origin === new URL(request.url).origin ? origin : undefined;
}

async function readBody(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new Error("UNSUPPORTED_MEDIA_TYPE");
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new Error("PAYLOAD_TOO_LARGE");
  try { return JSON.parse(text); } catch { throw new Error("INVALID_JSON"); }
}

function parseChat(value: unknown): SidekickChatRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_REQUEST");
  const body = value as Record<string, unknown>;
  if (body.version !== SIDEKICK_PLATFORM_VERSION || typeof body.message !== "string" || !body.message.trim() || body.message.length > 500) throw new Error("INVALID_REQUEST");
  const context = normalizeSidekickContext(body.context);
  const history = Array.isArray(body.history) ? body.history.map((turn) => {
    if (!turn || typeof turn !== "object" || Array.isArray(turn)) throw new Error("INVALID_HISTORY");
    const item = turn as Record<string, unknown>;
    if ((item.role !== "user" && item.role !== "assistant") || typeof item.content !== "string" || !item.content.trim() || item.content.length > 4_000) throw new Error("INVALID_HISTORY");
    return { role: item.role, content: item.content.trim() } as const;
  }).slice(-10) : undefined;
  if (body.model !== undefined && (typeof body.model !== "string" || body.model.length > 80)) throw new Error("INVALID_MODEL");
  return {
    version: SIDEKICK_PLATFORM_VERSION,
    conversationId: typeof body.conversationId === "string" ? body.conversationId.trim().slice(0, 160) : undefined,
    message: body.message.trim(),
    context,
    history,
    model: typeof body.model === "string" ? body.model.trim() : undefined,
  };
}

export async function onRequest(context: AiPagesContext): Promise<Response> {
  const origin = sameOrigin(context.request);
  if (context.request.headers.get("origin") && !origin) return json({ error: "CROSS_ORIGIN_REQUEST_DENIED" }, 403);
  const path = requestPath(context);
  if (context.request.method === "OPTIONS") return json({ ok: true }, 204, origin);
  try {
    const userId = await verifyUser(context);
    if (context.request.method === "POST" && path === "chat") {
      const request = parseChat(await readBody(context.request));
      // Prefer the project-level key when configured, otherwise resolve the
      // encrypted per-user key from Supabase. The browser never sends the key
      // through the AI-first endpoint.
      const providerKey = context.env.VIETAPI_API_KEY?.trim()
        || await storedSidekickProviderKey(context.request, context.env);
      const { created, execute } = await createAiRun(request, context.env, userId, providerKey);
      // Keep the run and its response in the same Pages request. A later SSE
      // request can land on another isolate, where an in-memory run map is not
      // available; returning the completed record avoids AI_RUN_NOT_FOUND and
      // makes the serverless path deterministic. The legacy stream endpoint
      // remains available for local/dev callers that still return QUEUED.
      await execute;
      const completed = getAiRun(created.runId, userId);
      if (!completed) throw new Error("AI_RUN_NOT_FOUND");
      return json({
        ...created,
        status: completed.status === "COMPLETED" ? "COMPLETED" : "FAILED",
        ...(completed.response ? { response: completed.response } : {}),
        ...(completed.errorCode ? { errorCode: completed.errorCode } : {}),
      }, 202, origin);
    }
    const streamMatch = /^runs\/([^/]+)\/stream$/u.exec(path);
    if (context.request.method === "GET" && streamMatch) {
      const after = Number(context.request.headers.get("last-event-id") ?? "0");
      return streamAiRun(streamMatch[1], Number.isSafeInteger(after) && after > 0 ? after : 0, userId);
    }
    const runMatch = /^runs\/([^/]+)$/u.exec(path);
    if (context.request.method === "GET" && runMatch) {
      const run = getAiRun(runMatch[1], userId);
      return run ? json(run, 200, origin) : json({ error: "AI_RUN_NOT_FOUND" }, 404, origin);
    }
    const actionMatch = /^runs\/([^/]+)\/actions\/([^/]+)\/(confirm|reject)$/u.exec(path);
    if (context.request.method === "POST" && actionMatch) {
      const decision = actionMatch[3] === "confirm" ? "CONFIRM" : "REJECT";
      const result = await decideAiAction(actionMatch[1], actionMatch[2], decision, userId, context.env);
      return json(result, 200, origin);
    }
    return json({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
  } catch (error) {
    const code = error instanceof Error ? error.message : "AI_ENDPOINT_FAILED";
    const status = code === "AUTH_REQUIRED" || code === "AUTH_INVALID" ? 401
      : code === "PAYLOAD_TOO_LARGE" ? 413
        : code === "UNSUPPORTED_MEDIA_TYPE" ? 415
          : code === "AI_RUN_NOT_FOUND" || code === "AI_ACTION_NOT_FOUND" ? 404
            : code === "AI_RUN_FORBIDDEN" || code === "AI_ACTION_FORBIDDEN" ? 403 : 400;
    return json({ error: code }, status, origin);
  }
}
