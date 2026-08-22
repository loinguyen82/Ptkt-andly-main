const MAX_RESPONSE_BYTES = 1_500_000;

export function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function requireCronSecret(request: Request): Response | undefined {
  const expected = Deno.env.get("NEWS_CRON_SECRET")?.trim();
  const supplied = request.headers.get("x-news-cron-secret")?.trim();
  if (!expected || !supplied || supplied !== expected) return json(401, { error: "UNAUTHORIZED" });
}

export async function fetchText(url: string, timeoutMs = 10_000): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers: { Accept: "application/rss+xml, application/xml, text/xml" }, signal: controller.signal });
    if (!response.ok) throw new Error(`UPSTREAM_${response.status}`);
    const body = await response.arrayBuffer();
    if (body.byteLength > MAX_RESPONSE_BYTES) throw new Error("UPSTREAM_TOO_LARGE");
    return new TextDecoder().decode(body);
  } finally {
    clearTimeout(timeout);
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 1000) : "UNKNOWN_ERROR";
}
