export interface NetlifyHttpEvent {
  httpMethod?: string;
  rawUrl?: string;
  path?: string;
  rawQuery?: string;
  headers?: Record<string, string | undefined>;
  body?: string | null;
}

export interface NetlifyRequestOptions {
  fallbackOrigin?: string;
  fallbackPath?: string;
}

export interface NetlifyWebResponse {
  statusCode: number;
  headers: Record<string, string>;
  body?: string;
  isBase64Encoded?: false;
}

function normalizeMethod(method: string | undefined): string {
  return method?.trim().toUpperCase() || "GET";
}

function resolveRequestUrl(
  event: NetlifyHttpEvent,
  { fallbackOrigin = "https://netlify.local", fallbackPath = "/" }: NetlifyRequestOptions = {},
): string {
  if (typeof event.rawUrl === "string" && event.rawUrl.trim()) {
    return event.rawUrl;
  }

  const url = new URL(event.path?.trim() || fallbackPath, fallbackOrigin);
  const query = event.rawQuery?.trim();
  if (query) url.search = query.startsWith("?") ? query.slice(1) : query;
  return url.toString();
}

function requestHeaders(headers: NetlifyHttpEvent["headers"]): Headers {
  const result = new Headers();
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (typeof value === "string") result.set(name, value);
  }
  return result;
}

export function netlifyEventToRequest(
  event: NetlifyHttpEvent | null | undefined,
  options?: NetlifyRequestOptions,
): Request {
  const input = event ?? {};
  const method = normalizeMethod(input.httpMethod);
  const body = method === "GET" || method === "HEAD" ? undefined : input.body ?? undefined;

  return new Request(resolveRequestUrl(input, options), {
    method,
    headers: requestHeaders(input.headers),
    body,
  });
}

export async function netlifyResponseFromWeb(
  response: Response,
  options: { omitBody?: boolean; includeBase64Flag?: boolean } = {},
): Promise<NetlifyWebResponse> {
  const body = options.omitBody ? undefined : await response.text();
  return {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    ...(body === undefined ? {} : { body }),
    ...(options.includeBase64Flag ? { isBase64Encoded: false as const } : {}),
  };
}
