import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "jsr:@supabase/server@^1";

const VIETAPI_URL = "https://api.vietapi.tech/v1/chat/completions";
const MAX_BODY_BYTES = 2_000_000;

function json(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export default {
  fetch: withSupabase({ auth: ["secret"] }, async (request) => {
    if (request.method !== "POST") return json(405, "METHOD_NOT_ALLOWED");
    const providerKey = request.headers.get("x-sidekick-provider-key")?.trim() ?? "";
    if (!/^sk-[A-Za-z0-9._-]+$/u.test(providerKey) || providerKey.length > 512) return json(400, "INVALID_PROVIDER_KEY");
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return json(413, "PAYLOAD_TOO_LARGE");
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) return json(413, "PAYLOAD_TOO_LARGE");

    try {
      const upstream = await fetch(VIETAPI_URL, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${providerKey}`,
          "Content-Type": "application/json",
          "Accept": "application/json, text/event-stream",
        },
        body,
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("content-type") ?? "application/json",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Sidekick-Upstream": "vietapi",
        },
      });
    } catch {
      return json(502, "VIETAPI_UPSTREAM_UNAVAILABLE");
    }
  }),
};
