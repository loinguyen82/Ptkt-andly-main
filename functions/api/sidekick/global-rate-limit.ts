/**
 * Minimal Durable Object binding surface used by Pages Functions. Keeping the
 * interface local avoids making the browser application depend on Cloudflare
 * runtime types.
 */
export interface SidekickGlobalRateLimitBinding {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

export type GlobalRateLimitResult = "NOT_CONFIGURED" | "ALLOWED" | "LIMITED" | "UNAVAILABLE";

const SIDEKICK_RATE_LIMIT_OBJECT_NAME = "sidekick-provider";

/**
 * A configured global limiter is fail-closed. It protects a server-funded
 * provider key, so silently falling back to an unbounded upstream call when
 * the Durable Object is unavailable would defeat its purpose. When no binding
 * is configured, the existing bounded in-isolate limiter remains active.
 */
export async function consumeGlobalSidekickRateLimit(
  binding: SidekickGlobalRateLimitBinding | undefined,
  clientIdentifier: string,
): Promise<GlobalRateLimitResult> {
  if (!binding) return "NOT_CONFIGURED";
  try {
    const id = binding.idFromName(SIDEKICK_RATE_LIMIT_OBJECT_NAME);
    const response = await binding.get(id).fetch(new Request("https://sidekick-rate-limit.internal/consume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: clientIdentifier }),
    }));
    if (response.status === 204) return "ALLOWED";
    if (response.status === 429) return "LIMITED";
    return "UNAVAILABLE";
  } catch {
    return "UNAVAILABLE";
  }
}
