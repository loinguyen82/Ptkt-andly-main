import { sidekickResponseHeaders } from "../../../src/sidekick/analyze-handler";
import { SIDEKICK_MAX_REQUEST_BODY_BYTES } from "../../../src/sidekick/config";
import type { SidekickEndpointInput, SidekickEndpointResult } from "../../../src/sidekick/request-policy";
import { consumeGlobalSidekickRateLimit, type SidekickGlobalRateLimitBinding } from "./global-rate-limit";
import { storedSidekickProviderKey } from "./credential-backend";
import { SIDEKICK_PROVIDER_BASE_URL } from "../../../src/sidekick/config";

export interface SidekickPagesContext {
  request: Request;
  env: {
    VIETAPI_API_KEY?: string;
    SUPABASE_URL?: string;
    SUPABASE_SECRET_KEY?: string;
    SUPABASE_SERVICE_ROLE_KEY?: string;
    SIDEKICK_RATE_LIMITER?: SidekickGlobalRateLimitBinding;
  };
}

type BodyReadResult =
  | { status: "OK"; body: string }
  | { status: "ABORTED" | "INVALID" | "TOO_LARGE" };

type SidekickEndpointHandler = (input: SidekickEndpointInput) => Promise<SidekickEndpointResult>;

/**
 * Cloudflare supplies this header at the edge and removes any client-supplied
 * value. A missing header must not opt a request out of the provider limit:
 * use a stable per-endpoint anonymous bucket as the safe fallback instead.
 */
function trustedClientIdentifier(request: Request): string {
  const connectingIp = request.headers.get("cf-connecting-ip")?.trim();
  if (connectingIp) return `ip:${connectingIp.slice(0, 200)}`;
  return `anonymous:${new URL(request.url).pathname}`;
}

function jsonResponse(result: SidekickEndpointResult, sameOrigin?: string): Response {
  return new Response(
    result.body === undefined ? null : JSON.stringify(result.body),
    {
      status: result.status,
      headers: sidekickResponseHeaders(sameOrigin),
    },
  );
}

function proxiedProviderFetch(env: SidekickPagesContext["env"]): typeof fetch | undefined {
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/$/u, "");
  const proxySecret = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!supabaseUrl || !proxySecret) return undefined;
  const proxyUrl = `${supabaseUrl}/functions/v1/vietapi-proxy`;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const sourceUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!sourceUrl.startsWith(SIDEKICK_PROVIDER_BASE_URL)) return fetch(input, init);
    const headers = new Headers(init?.headers);
    const providerKey = (headers.get("Authorization") ?? "").replace(/^Bearer\s+/iu, "").trim();
    headers.delete("Authorization");
    headers.set("X-Sidekick-Provider-Key", providerKey);
    headers.set("Authorization", `Bearer ${proxySecret}`);
    headers.set("apikey", proxySecret);
    const response = await fetch(proxyUrl, { ...init, headers });
    if ((response.status === 401 || response.status === 403)
      && response.headers.get("X-Sidekick-Upstream") !== "vietapi") {
      void response.body?.cancel().catch(() => undefined);
      return new Response(JSON.stringify({ error: "SIDEKICK_PROXY_AUTH_FAILED" }), {
        status: 502,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    return response;
  }) as typeof fetch;
}

async function readBoundedBody(request: Request): Promise<BodyReadResult> {
  if (request.signal.aborted) return { status: "ABORTED" };
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && /^\d+$/u.test(declaredLength) && Number(declaredLength) > SIDEKICK_MAX_REQUEST_BODY_BYTES) {
    void request.body?.cancel().catch(() => undefined);
    return { status: "TOO_LARGE" };
  }
  if (!request.body) return { status: "OK", body: "" };

  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = request.body.getReader();
  } catch {
    return { status: "INVALID" };
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  let receivedBytes = 0;
  const abortReader = () => { void reader.cancel().catch(() => undefined); };
  if (request.signal.aborted) abortReader();
  else request.signal.addEventListener("abort", abortReader, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.byteLength;
      if (receivedBytes > SIDEKICK_MAX_REQUEST_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { status: "TOO_LARGE" };
      }
      body += decoder.decode(value, { stream: true });
    }
    if (request.signal.aborted) return { status: "ABORTED" };
    body += decoder.decode();
    return { status: "OK", body };
  } catch {
    return { status: request.signal.aborted ? "ABORTED" : "INVALID" };
  } finally {
    request.signal.removeEventListener("abort", abortReader);
    reader.releaseLock();
  }
}

export async function handleSidekickEndpointRequest(
  context: SidekickPagesContext,
  handler: SidekickEndpointHandler,
): Promise<Response> {
  const requestOrigin = context.request.headers.get("origin");
  const serverOrigin = new URL(context.request.url).origin;
  const sameOrigin = requestOrigin === serverOrigin ? requestOrigin : undefined;
  if (requestOrigin && !sameOrigin) {
    return jsonResponse({ status: 403, body: { error: "CROSS_ORIGIN_REQUEST_DENIED" } });
  }

  if (context.request.method === "OPTIONS") {
    return jsonResponse(await handler({ method: "OPTIONS", body: "", signal: context.request.signal }), sameOrigin);
  }
  if (context.request.method !== "POST") {
    return jsonResponse(await handler({ method: context.request.method, body: "", signal: context.request.signal }), sameOrigin);
  }

  const mediaType = context.request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (!mediaType || !/^application\/(?:[a-z0-9!#$&^_.+-]+\+)?json$/u.test(mediaType)) {
    return jsonResponse({ status: 415, body: { error: "UNSUPPORTED_MEDIA_TYPE" } }, sameOrigin);
  }

  const clientIdentifier = trustedClientIdentifier(context.request);
  const globalRateLimit = await consumeGlobalSidekickRateLimit(
    context.env.SIDEKICK_RATE_LIMITER,
    clientIdentifier,
  );
  if (globalRateLimit === "LIMITED") {
    return jsonResponse({ status: 429, body: { error: "SIDEKICK_RATE_LIMITED" } }, sameOrigin);
  }
  if (globalRateLimit === "UNAVAILABLE") {
    return jsonResponse({ status: 503, body: { error: "SIDEKICK_RATE_LIMIT_UNAVAILABLE" } }, sameOrigin);
  }

  const bodyResult = await readBoundedBody(context.request);
  if (bodyResult.status === "TOO_LARGE") return jsonResponse({ status: 413, body: { error: "PAYLOAD_TOO_LARGE" } }, sameOrigin);
  if (bodyResult.status === "ABORTED") return jsonResponse({ status: 499, body: { error: "REQUEST_ABORTED" } }, sameOrigin);
  if (bodyResult.status === "INVALID") return jsonResponse({ status: 400, body: { error: "INVALID_REQUEST_BODY" } }, sameOrigin);

  const explicitKey = context.request.headers.get("x-sidekick-provider-key") ?? undefined;
  const storedKey = explicitKey || context.env.VIETAPI_API_KEY ? undefined : await storedSidekickProviderKey(context.request, context.env);
  const result = await handler({
    method: context.request.method,
    providerKeyHeader: explicitKey ?? storedKey,
    environmentKey: context.env.VIETAPI_API_KEY,
    clientIdentifier,
    body: bodyResult.body,
    signal: context.request.signal,
    providerFetch: proxiedProviderFetch(context.env),
  });
  return jsonResponse(result, sameOrigin);
}
