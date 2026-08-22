import {
  SIDEKICK_ANALYZE_PATH,
  handleSidekickAnalyze,
  sidekickResponseHeaders,
  type SidekickAnalyzeInput,
  type SidekickAnalyzeResult,
} from "../../src/sidekick/analyze-handler";
import { SIDEKICK_MAX_REQUEST_BODY_BYTES } from "../../src/sidekick/config";

type NetlifyEvent = {
  httpMethod?: string;
  rawUrl?: string;
  headers?: Record<string, string | undefined>;
  body?: string | null;
  signal?: AbortSignal;
};

type NetlifyResponse = { statusCode: number; headers: Record<string, string>; body: string };
type SidekickAnalyzeHandler = (input: SidekickAnalyzeInput) => Promise<SidekickAnalyzeResult>;

const JSON_MEDIA_TYPE = /^application\/(?:[a-z0-9!#$&^_.+-]+\+)?json$/u;
const ANONYMOUS_CLIENT_IDENTIFIER = `anonymous:${SIDEKICK_ANALYZE_PATH}`;

function header(event: NetlifyEvent, name: string): string | undefined {
  const normalizedName = name.toLowerCase();
  for (const [candidate, value] of Object.entries(event.headers ?? {})) {
    if (candidate.toLowerCase() === normalizedName && typeof value === "string") return value;
  }
  return undefined;
}

function deploymentOrigin(event: NetlifyEvent): string | undefined {
  const host = header(event, "host")?.trim();
  const protocol = (header(event, "x-forwarded-proto") ?? "https").split(",", 1)[0]?.trim().toLowerCase();
  if (host && (protocol === "http" || protocol === "https")) {
    try {
      return new URL(`${protocol}://${host}`).origin;
    } catch {
      // Fall through to rawUrl when the platform supplied an unusual Host value.
    }
  }
  if (event.rawUrl?.trim()) {
    try {
      return new URL(event.rawUrl).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function matchingRequestOrigin(event: NetlifyEvent): { allowed: boolean; sameOrigin?: string } {
  const requestOrigin = header(event, "origin")?.trim();
  if (!requestOrigin) return { allowed: true };
  const serverOrigin = deploymentOrigin(event);
  try {
    const normalizedRequestOrigin = new URL(requestOrigin).origin;
    if (serverOrigin && normalizedRequestOrigin === serverOrigin) {
      return { allowed: true, sameOrigin: normalizedRequestOrigin };
    }
  } catch {
    // A malformed Origin cannot be proven same-origin.
  }
  return { allowed: false };
}

function clientIdentifier(event: NetlifyEvent): string {
  const connectingIp = header(event, "x-forwarded-for")
    ?.split(",", 1)[0]
    ?.trim()
    .slice(0, 200);
  return connectingIp || ANONYMOUS_CLIENT_IDENTIFIER;
}

function response(result: SidekickAnalyzeResult, sameOrigin?: string): NetlifyResponse {
  return {
    statusCode: result.status,
    headers: sidekickResponseHeaders(sameOrigin),
    body: result.body === undefined ? "" : JSON.stringify(result.body),
  };
}

export async function handleNetlifySidekickAnalyze(
  event: NetlifyEvent,
  analyze: SidekickAnalyzeHandler = handleSidekickAnalyze,
): Promise<NetlifyResponse> {
  const origin = matchingRequestOrigin(event);
  if (!origin.allowed) {
    return response({ status: 403, body: { error: "CROSS_ORIGIN_REQUEST_DENIED" } });
  }

  const method = event.httpMethod?.trim().toUpperCase() || "GET";
  if (method !== "POST") {
    const result = await analyze({
      method,
      providerKeyHeader: header(event, "x-sidekick-provider-key"),
      environmentKey: process.env.VIETAPI_API_KEY,
      clientIdentifier: clientIdentifier(event),
      body: "",
      signal: event.signal,
    });
    return response(result, origin.sameOrigin);
  }

  const mediaType = header(event, "content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (!mediaType || !JSON_MEDIA_TYPE.test(mediaType)) {
    return response({ status: 415, body: { error: "UNSUPPORTED_MEDIA_TYPE" } }, origin.sameOrigin);
  }

  if (event.signal?.aborted) {
    return response({ status: 499, body: { error: "REQUEST_ABORTED" } }, origin.sameOrigin);
  }

  const declaredLength = header(event, "content-length")?.trim();
  if (declaredLength && /^\d+$/u.test(declaredLength) && Number(declaredLength) > SIDEKICK_MAX_REQUEST_BODY_BYTES) {
    return response({ status: 413, body: { error: "PAYLOAD_TOO_LARGE" } }, origin.sameOrigin);
  }

  const body = event.body ?? "";
  if (new TextEncoder().encode(body).byteLength > SIDEKICK_MAX_REQUEST_BODY_BYTES) {
    return response({ status: 413, body: { error: "PAYLOAD_TOO_LARGE" } }, origin.sameOrigin);
  }

  const result = await analyze({
    method,
    providerKeyHeader: header(event, "x-sidekick-provider-key"),
    environmentKey: process.env.VIETAPI_API_KEY,
    clientIdentifier: clientIdentifier(event),
    body,
    signal: event.signal,
  });
  return response(result, origin.sameOrigin);
}

export const handler = (event: NetlifyEvent): Promise<NetlifyResponse> => handleNetlifySidekickAnalyze(event);

export default { handler };
