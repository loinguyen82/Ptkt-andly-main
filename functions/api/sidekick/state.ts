import { isSidekickModelId, type SidekickModelId } from "../../../src/sidekick/model-catalog";
import type { DemoPagesContext } from "../demo/backend";

const MAX_BODY_BYTES = 128 * 1024;
const MAX_MESSAGES = 40;
const MAX_MARKET_FINGERPRINT = 240;

type StateMessage = { id: string; role: "user" | "assistant"; content: string; source?: "AI" | "ENGINE"; model?: SidekickModelId; createdAt: number };
class StateError extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" } });
}
function config(env: DemoPagesContext["env"]) {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/u.test(url) || !key) throw new StateError(503, "SUPABASE_NOT_CONFIGURED");
  return { url, key };
}
function token(request: Request): string {
  const match = /^Bearer\s+([^\s]+)$/iu.exec(request.headers.get("authorization")?.trim() ?? "");
  if (!match?.[1] || match[1].length > 8_000) throw new StateError(401, "AUTH_REQUIRED");
  return match[1];
}
async function supabase(c: { url: string; key: string }, accessToken: string | undefined, path: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("apikey", c.key); headers.set("Accept", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`${c.url}${path}`, { ...init, headers });
  const text = await response.text();
  let body: unknown; try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  if (!response.ok) throw new StateError(response.status === 401 ? 401 : 502, response.status === 401 ? "AUTH_INVALID" : "SUPABASE_REQUEST_FAILED");
  return body;
}
async function userId(c: { url: string; key: string }, bearer: string): Promise<string> {
  const body = await supabase(c, bearer, "/auth/v1/user");
  const id = body && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
  if (typeof id !== "string") throw new StateError(401, "AUTH_INVALID");
  return id;
}
async function rpc<T>(c: { url: string; key: string }, name: string, payload: Record<string, unknown>): Promise<T> {
  const privileged = c.key.startsWith("sb_secret_") ? undefined : c.key;
  const body = await supabase(c, privileged, `/rest/v1/rpc/${name}`, { method: "POST", body: JSON.stringify(payload) });
  if (!Array.isArray(body) || body.length !== 1) throw new StateError(502, "SUPABASE_INVALID_RESPONSE");
  return body[0] as T;
}
function marketFingerprint(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > MAX_MARKET_FINGERPRINT) throw new StateError(400, "INVALID_MARKET_FINGERPRINT");
  return value.trim();
}
function parseMessages(value: unknown): StateMessage[] {
  if (!Array.isArray(value) || value.length > MAX_MESSAGES) throw new StateError(400, "INVALID_MESSAGES");
  return value.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new StateError(400, "INVALID_MESSAGES");
    const message = item as Record<string, unknown>;
    if (typeof message.id !== "string" || !/^[A-Za-z0-9._:-]{8,160}$/u.test(message.id)
      || (message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string"
      || !message.content.trim() || message.content.length > 12_000
      || (message.source !== undefined && message.source !== "AI" && message.source !== "ENGINE")
      || (message.model !== undefined && !isSidekickModelId(message.model))
      || typeof message.createdAt !== "number" || !Number.isSafeInteger(message.createdAt) || message.createdAt < 0) throw new StateError(400, "INVALID_MESSAGES");
    return { id: message.id, role: message.role, content: message.content.trim(), source: message.source, model: message.model, createdAt: message.createdAt };
  });
}
async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new StateError(415, "UNSUPPORTED_MEDIA_TYPE");
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new StateError(413, "PAYLOAD_TOO_LARGE");
  try { const body: unknown = JSON.parse(text); if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>; } catch { /* handled below */ }
  throw new StateError(400, "INVALID_JSON");
}

export async function onRequest(context: DemoPagesContext): Promise<Response> {
  try {
    const origin = context.request.headers.get("origin");
    if (origin && origin !== new URL(context.request.url).origin) return json({ error: "CROSS_ORIGIN_REQUEST_DENIED" }, 403);
    if (context.request.method === "OPTIONS") return new Response(null, { status: 204, headers: { Allow: "GET, POST, OPTIONS" } });
    if (context.request.method !== "GET" && context.request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const c = config(context.env); const id = await userId(c, token(context.request));
    if (context.request.method === "GET") {
      const fingerprint = marketFingerprint(new URL(context.request.url).searchParams.get("marketFingerprint"));
      return json({ state: await rpc(c, "sidekick_get_state", { p_user_id: id, p_market_fingerprint: fingerprint, p_limit: MAX_MESSAGES }) });
    }
    const body = await readBody(context.request);
    const fingerprint = marketFingerprint(body.marketFingerprint);
    if (!isSidekickModelId(body.model)) throw new StateError(400, "INVALID_MODEL");
    const messages = parseMessages(body.messages);
    return json({ state: await rpc(c, "sidekick_save_state", { p_user_id: id, p_market_fingerprint: fingerprint, p_model: body.model, p_messages: messages }) });
  } catch (cause) {
    const error = cause instanceof StateError ? cause : new StateError(500, "SIDEKICK_STATE_FAILED");
    return json({ error: error.code }, error.status);
  }
}
