import type { DemoPagesContext } from "../demo/backend";

type Env = DemoPagesContext["env"];
type Config = { url: string; key: string };

function config(env: Env): Config | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  return url && /^https:\/\/[a-z0-9-]+\.supabase\.co$/u.test(url) && key ? { url, key } : null;
}

async function request(c: Config, bearer: string | undefined, path: string, init: RequestInit = {}): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("apikey", c.key); headers.set("Accept", "application/json");
  if (bearer) headers.set("Authorization", `Bearer ${bearer}`);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`${c.url}${path}`, { ...init, headers });
  if (!response.ok) return undefined;
  return response.json().catch(() => undefined);
}

async function verifiedUser(c: Config, authorization: string | null): Promise<string | null> {
  const match = /^Bearer\s+([^\s]+)$/iu.exec(authorization?.trim() ?? "");
  if (!match?.[1]) return null;
  const body = await request(c, match[1], "/auth/v1/user");
  return body && typeof body === "object" && typeof (body as { id?: unknown }).id === "string" ? (body as { id: string }).id : null;
}

async function rpc(c: Config, name: string, payload: Record<string, unknown>): Promise<unknown> {
  const authorization = c.key.startsWith("sb_secret_") ? undefined : c.key;
  return request(c, authorization, `/rest/v1/rpc/${name}`, { method: "POST", body: JSON.stringify(payload) });
}

export async function storedSidekickProviderKey(requestValue: Request, env: Env): Promise<string | undefined> {
  const c = config(env); if (!c) return undefined;
  const userId = await verifiedUser(c, requestValue.headers.get("authorization")); if (!userId) return undefined;
  const rows = await rpc(c, "sidekick_get_provider_key", { p_user_id: userId });
  const key = Array.isArray(rows) && rows[0] && typeof rows[0] === "object" ? (rows[0] as { provider_key?: unknown }).provider_key : undefined;
  return typeof key === "string" ? key : undefined;
}

export async function handleSidekickCredentialRequest(context: DemoPagesContext): Promise<Response> {
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  const c = config(context.env);
  if (!c) return new Response(JSON.stringify({ error: "SUPABASE_NOT_CONFIGURED" }), { status: 503, headers });
  const userId = await verifiedUser(c, context.request.headers.get("authorization"));
  if (!userId) return new Response(JSON.stringify({ error: "AUTH_REQUIRED" }), { status: 401, headers });
  if (context.request.method === "GET") {
    const rows = await rpc(c, "sidekick_provider_key_status", { p_user_id: userId });
    return new Response(JSON.stringify({ configured: Boolean(Array.isArray(rows) && rows[0]?.configured) }), { headers });
  }
  if (context.request.method === "DELETE") {
    await rpc(c, "sidekick_delete_provider_key", { p_user_id: userId });
    return new Response(JSON.stringify({ configured: false }), { headers });
  }
  if (context.request.method !== "POST") return new Response(JSON.stringify({ error: "METHOD_NOT_ALLOWED" }), { status: 405, headers });
  const body = await context.request.json().catch(() => undefined) as { providerKey?: unknown } | undefined;
  if (typeof body?.providerKey !== "string" || !/^sk-[A-Za-z0-9._-]{8,500}$/u.test(body.providerKey)) return new Response(JSON.stringify({ error: "INVALID_PROVIDER_KEY" }), { status: 400, headers });
  const result = await rpc(c, "sidekick_save_provider_key", { p_user_id: userId, p_provider_key: body.providerKey });
  if (!result) return new Response(JSON.stringify({ error: "SUPABASE_REQUEST_FAILED" }), { status: 502, headers });
  return new Response(JSON.stringify({ configured: true }), { headers });
}
