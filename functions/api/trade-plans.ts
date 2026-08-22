import { isTradePlanHistoryEvent, type TradePlanHistoryEvent } from "../../src/features/trade-plan/planViewModel";

interface TradePlanEnv {
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

interface TradePlanContext {
  request: Request;
  env: TradePlanEnv;
}

interface StoredPlanRow {
  id: string;
  payload: unknown;
  created_at: string;
}

class TradePlanApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

const MAX_BODY_BYTES = 24_000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" },
  });
}

function config(env: TradePlanEnv): { url: string; key: string } {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/u.test(url) || !key) throw new TradePlanApiError(503, "SUPABASE_NOT_CONFIGURED");
  return { url, key };
}

function bearer(request: Request): string {
  const match = /^Bearer\s+([^\s]+)$/iu.exec(request.headers.get("authorization")?.trim() ?? "");
  if (!match?.[1] || match[1].length > 8_000) throw new TradePlanApiError(401, "AUTH_REQUIRED");
  return match[1];
}

async function supabase(
  connection: { url: string; key: string },
  accessToken: string | undefined,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("apikey", connection.key);
  headers.set("Accept", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`${connection.url}${path}`, { ...init, headers });
  const text = await response.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  if (!response.ok) throw new TradePlanApiError(response.status === 401 ? 401 : 502, response.status === 401 ? "AUTH_INVALID" : "SUPABASE_REQUEST_FAILED");
  return body;
}

async function userId(connection: { url: string; key: string }, token: string): Promise<string> {
  const body = await supabase(connection, token, "/auth/v1/user");
  const id = body && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
  if (typeof id !== "string" || !id) throw new TradePlanApiError(401, "AUTH_INVALID");
  return id;
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new TradePlanApiError(415, "UNSUPPORTED_MEDIA_TYPE");
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new TradePlanApiError(413, "PAYLOAD_TOO_LARGE");
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* normalized below */ }
  throw new TradePlanApiError(400, "INVALID_JSON");
}

function responseEvent(row: unknown): Record<string, unknown> {
  if (!row || typeof row !== "object") throw new TradePlanApiError(502, "INVALID_PLAN_HISTORY_RESPONSE");
  const value = row as Partial<StoredPlanRow>;
  if (!isTradePlanHistoryEvent(value.payload)) throw new TradePlanApiError(502, "INVALID_PLAN_HISTORY_RESPONSE");
  return {
    ...value.payload,
    ...(typeof value.id === "string" ? { id: value.id } : {}),
    ...(typeof value.created_at === "string" ? { createdAt: value.created_at } : {}),
  };
}

async function record(connection: { url: string; key: string }, ownerId: string, event: TradePlanHistoryEvent): Promise<Record<string, unknown>> {
  const body = await supabase(connection, undefined, "/rest/v1/rpc/trade_plan_record_event", {
    method: "POST",
    body: JSON.stringify({
      p_user_id: ownerId,
      p_workspace_key: "spidertrend-default",
      p_event_key: event.eventKey,
      p_plan_key: event.planKey,
      p_symbol: event.symbol,
      p_timeframe: event.timeframe,
      p_as_of_close_time: event.asOfCloseTime,
      p_payload: event,
    }),
  });
  const row = Array.isArray(body) ? body[0] : body;
  return responseEvent(row);
}

export async function onRequest(context: TradePlanContext): Promise<Response> {
  try {
    const origin = context.request.headers.get("origin");
    if (origin && origin !== new URL(context.request.url).origin) return json({ error: "CROSS_ORIGIN_REQUEST_DENIED" }, 403);
    if (context.request.method === "OPTIONS") return new Response(null, { status: 204, headers: { Allow: "GET, POST, OPTIONS" } });
    if (context.request.method !== "GET" && context.request.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const connection = config(context.env);
    const ownerId = await userId(connection, bearer(context.request));

    if (context.request.method === "GET") {
      const body = await supabase(connection, undefined, `/rest/v1/trade_plan_events?owner_id=eq.${encodeURIComponent(ownerId)}&select=id,payload,created_at&order=created_at.desc&limit=30`);
      const events = Array.isArray(body) ? body.flatMap((row) => {
        try { return [responseEvent(row)]; } catch { return []; }
      }) : [];
      return json({ events });
    }

    const body = await readBody(context.request);
    if (!isTradePlanHistoryEvent(body.event)) throw new TradePlanApiError(400, "INVALID_PLAN_EVENT");
    const event = await record(connection, ownerId, body.event);
    return json({ event }, 201);
  } catch (cause) {
    const error = cause instanceof TradePlanApiError ? cause : new TradePlanApiError(500, "TRADE_PLAN_API_FAILED");
    return json({ error: error.code }, error.status);
  }
}
