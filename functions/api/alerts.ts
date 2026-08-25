import {
  PersistentAlertExpiryError,
  normalizePersistentAlertExpiry,
} from "../../src/alerts/persistent-alert-policy";
import { validateAlertRule, type AlertRule } from "../../src/sidekick-platform/dsl";

interface AlertsEnv { SUPABASE_URL?: string; SUPABASE_SECRET_KEY?: string; SUPABASE_SERVICE_ROLE_KEY?: string }
interface AlertsContext { request: Request; env: AlertsEnv }
class AlertApiError extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Vary: "Origin" } });
}

function config(env: AlertsEnv): { url: string; key: string } {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!url || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/u.test(url) || !key) throw new AlertApiError(503, "SUPABASE_NOT_CONFIGURED");
  return { url, key };
}

function bearer(request: Request): string {
  const match = /^Bearer\s+([^\s]+)$/iu.exec(request.headers.get("authorization")?.trim() ?? "");
  if (!match?.[1] || match[1].length > 8_000) throw new AlertApiError(401, "AUTH_REQUIRED");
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
  if (!response.ok) throw new AlertApiError(response.status === 401 ? 401 : 502, response.status === 401 ? "AUTH_INVALID" : "SUPABASE_REQUEST_FAILED");
  return body;
}

async function userId(c: { url: string; key: string }, accessToken: string): Promise<string> {
  const body = await supabase(c, accessToken, "/auth/v1/user");
  const id = body && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
  if (typeof id !== "string" || !id) throw new AlertApiError(401, "AUTH_INVALID");
  return id;
}

async function workspaceId(c: { url: string; key: string }, ownerId: string): Promise<string> {
  const body = await supabase(c, undefined, "/rest/v1/rpc/sidekick_get_or_create_workspace", { method: "POST", body: JSON.stringify({ p_user_id: ownerId, p_external_key: "spidertrend-default" }) });
  const id = Array.isArray(body) ? body[0] : body;
  if (typeof id !== "string") throw new AlertApiError(502, "SUPABASE_INVALID_WORKSPACE");
  return id;
}

function readDefinition(value: unknown): AlertRule {
  try { return validateAlertRule(value); } catch { throw new AlertApiError(400, "INVALID_ALERT_DEFINITION"); }
}

function readExpiry(value: unknown, nowMs: number): string {
  try {
    return normalizePersistentAlertExpiry(value, nowMs);
  } catch (cause) {
    if (cause instanceof PersistentAlertExpiryError) throw new AlertApiError(400, cause.code);
    throw new AlertApiError(400, "INVALID_ALERT_EXPIRY");
  }
}

async function expireOwnerAlerts(c: { url: string; key: string }, ownerId: string, nowIso: string): Promise<void> {
  await supabase(
    c,
    undefined,
    `/rest/v1/alerts?owner_id=eq.${encodeURIComponent(ownerId)}&status=in.(ACTIVE,PAUSED)&expires_at=lte.${encodeURIComponent(nowIso)}`,
    { method: "PATCH", body: JSON.stringify({ status: "EXPIRED" }) },
  );
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new AlertApiError(415, "UNSUPPORTED_MEDIA_TYPE");
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > 32_000) throw new AlertApiError(413, "PAYLOAD_TOO_LARGE");
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* invalid JSON below */ }
  throw new AlertApiError(400, "INVALID_JSON");
}

export async function onRequest(context: AlertsContext): Promise<Response> {
  try {
    const origin = context.request.headers.get("origin");
    if (origin && origin !== new URL(context.request.url).origin) return json({ error: "CROSS_ORIGIN_REQUEST_DENIED" }, 403);
    if (context.request.method === "OPTIONS") return new Response(null, { status: 204, headers: { Allow: "GET, POST, PATCH, DELETE, OPTIONS" } });
    if (!["GET", "POST", "PATCH", "DELETE"].includes(context.request.method)) return json({ error: "METHOD_NOT_ALLOWED" }, 405);
    const c = config(context.env);
    const id = await userId(c, bearer(context.request));
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (context.request.method === "GET") {
      await expireOwnerAlerts(c, id, nowIso);
      const body = await supabase(c, undefined, `/rest/v1/alerts?owner_id=eq.${encodeURIComponent(id)}&status=neq.DELETED&select=id,name,definition,status,expires_at,created_at,updated_at&order=created_at.desc`);
      return json({ alerts: Array.isArray(body) ? body : [] });
    }

    const body = await readBody(context.request);
    const alertId = typeof body.id === "string" && /^[0-9a-f-]{20,80}$/iu.test(body.id) ? body.id : undefined;
    if (context.request.method === "POST") {
      const definition = readDefinition(body.definition);
      const workspace = await workspaceId(c, id);
      const expiresAt = readExpiry(body.expiresAt, Date.now());
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : `${definition.symbol} ${definition.timeframe} alert`;
      const created = await supabase(c, undefined, "/rest/v1/alerts", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ owner_id: id, workspace_id: workspace, name, definition, status: "ACTIVE", expires_at: expiresAt }) });
      return json({ alert: Array.isArray(created) ? created[0] : created }, 201);
    }
    if (!alertId) throw new AlertApiError(400, "INVALID_ALERT_ID");

    if (context.request.method === "PATCH") {
      const patch: Record<string, unknown> = {};
      if (body.status === "ACTIVE" || body.status === "PAUSED" || body.status === "DELETED") patch.status = body.status;
      if (body.definition !== undefined) patch.definition = readDefinition(body.definition);
      if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim().slice(0, 120);
      if (!Object.keys(patch).length) throw new AlertApiError(400, "INVALID_ALERT_UPDATE");

      const activeGuard = patch.status === "ACTIVE" ? `&expires_at=gt.${encodeURIComponent(nowIso)}` : "";
      const updated = await supabase(c, undefined, `/rest/v1/alerts?id=eq.${encodeURIComponent(alertId)}&owner_id=eq.${encodeURIComponent(id)}${activeGuard}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(patch) });
      const row = Array.isArray(updated) ? updated[0] : updated;
      if (patch.status === "ACTIVE" && !row) throw new AlertApiError(409, "ALERT_EXPIRED_OR_NOT_FOUND");
      return json({ alert: row });
    }

    await supabase(c, undefined, `/rest/v1/alerts?id=eq.${encodeURIComponent(alertId)}&owner_id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status: "DELETED" }) });
    return json({ ok: true });
  } catch (cause) {
    const error = cause instanceof AlertApiError ? cause : new AlertApiError(500, "ALERT_API_FAILED");
    return json({ error: error.code }, error.status);
  }
}
