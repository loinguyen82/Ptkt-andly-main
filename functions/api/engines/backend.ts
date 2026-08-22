import type { DemoPagesContext } from "../demo/backend";

const MAX_BODY_BYTES = 512 * 1024;
const SYMBOL_PATTERN = /^[A-Z0-9_]{2,40}$/u;

class EngineApiError extends Error {
  public constructor(public readonly status: number, public readonly code: string) { super(code); }
}

function json(body: unknown, status = 200, origin?: string): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, content-type");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function getOrigin(request: Request): string | undefined {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin ? origin ?? undefined : undefined;
}

async function body(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new EngineApiError(415, "UNSUPPORTED_MEDIA_TYPE");
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) throw new EngineApiError(413, "PAYLOAD_TOO_LARGE");
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new EngineApiError(400, "INVALID_JSON"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new EngineApiError(400, "INVALID_JSON");
  return value as Record<string, unknown>;
}

function token(request: Request): string {
  const match = /^Bearer\s+([^\s]+)$/iu.exec(request.headers.get("authorization")?.trim() ?? "");
  if (!match?.[1]) throw new EngineApiError(401, "AUTH_REQUIRED");
  return match[1];
}

function config(env: DemoPagesContext["env"]): { url: string; key: string } {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!url || !key) throw new EngineApiError(503, "SUPABASE_NOT_CONFIGURED");
  return { url, key };
}

async function supabase(configValue: { url: string; key: string }, path: string, payload: Record<string, unknown>): Promise<unknown> {
  const headers: Record<string, string> = {
    apikey: configValue.key,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  // New sb_secret keys must be sent through `apikey` only. Legacy JWT-based
  // service_role keys still need Authorization for PostgREST role selection.
  if (!configValue.key.startsWith("sb_secret_")) headers.Authorization = `Bearer ${configValue.key}`;
  const response = await fetch(`${configValue.url}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  let parsed: unknown;
  try { parsed = text ? JSON.parse(text) : undefined; } catch { parsed = undefined; }
  if (!response.ok) throw new EngineApiError(response.status === 401 ? 401 : 502, response.status === 401 ? "AUTH_INVALID" : "SUPABASE_REQUEST_FAILED");
  return parsed;
}

export async function handleEngineSnapshotRequest(context: DemoPagesContext): Promise<Response> {
  const origin = getOrigin(context.request);
  if (context.request.headers.get("origin") && !origin) return json({ error: "CROSS_ORIGIN_REQUEST_DENIED" }, 403);
  if (context.request.method === "OPTIONS") return json({ ok: true }, 204, origin);
  try {
    if (context.request.method !== "POST") throw new EngineApiError(405, "METHOD_NOT_ALLOWED");
    const value = await body(context.request);
    const accessToken = token(context.request);
    const userResponse = await fetch(`${config(context.env).url}/auth/v1/user`, {
      headers: { apikey: config(context.env).key, Authorization: `Bearer ${accessToken}` },
    });
    if (!userResponse.ok) throw new EngineApiError(401, "AUTH_INVALID");
    const user = await userResponse.json() as { id?: unknown };
    if (typeof user.id !== "string" || !user.id) throw new EngineApiError(401, "AUTH_INVALID");
    const engineId = typeof value.engineId === "string" ? value.engineId.trim() : "";
    const engineVersion = typeof value.engineVersion === "string" ? value.engineVersion.trim() : "";
    const symbol = typeof value.symbol === "string" ? value.symbol.trim().toUpperCase() : "";
    const timeframe = typeof value.timeframe === "string" ? value.timeframe.trim() : "";
    const snapshotId = typeof value.snapshotId === "string" ? value.snapshotId.trim() : "";
    const asOfCloseTime = value.asOfCloseTime;
    if (!engineId || !engineVersion || !SYMBOL_PATTERN.test(symbol) || !timeframe || !snapshotId || !Number.isSafeInteger(asOfCloseTime) || (asOfCloseTime as number) < 0 || value.payload === undefined || value.payload === null) {
      throw new EngineApiError(400, "INVALID_ENGINE_SNAPSHOT");
    }
    const result = await supabase(config(context.env), "/rest/v1/rpc/record_engine_snapshot", {
      p_user_id: user.id,
      p_engine_id: engineId,
      p_engine_version: engineVersion,
      p_symbol: symbol,
      p_timeframe: timeframe,
      p_snapshot_id: snapshotId,
      p_as_of_close_time: asOfCloseTime,
      p_input_fingerprint: typeof value.inputFingerprint === "string" ? value.inputFingerprint : null,
      p_payload: value.payload,
    });
    if (!Array.isArray(result) || !result[0]) throw new EngineApiError(502, "SUPABASE_INVALID_RESPONSE");
    return json({ snapshot: result[0] }, 200, origin);
  } catch (error) {
    if (error instanceof EngineApiError) return json({ error: error.code }, error.status, origin);
    return json({ error: "ENGINE_BACKEND_FAILED" }, 500, origin);
  }
}
