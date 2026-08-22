export type BinanceProxyTarget = "SPOT" | "FUTURES";

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

const TARGETS = {
  SPOT: {
    origin: "https://data-api.binance.vision",
    prefix: "/api/v3",
  },
  FUTURES: {
    origin: "https://fapi.binance.com",
    prefix: "/fapi/v1",
  },
} as const;

function normalizedPath(
  path: string | readonly string[] | undefined,
): string | null {
  const segments = Array.isArray(path)
    ? path
    : typeof path === "string"
      ? path.split("/")
      : [];
  const encoded: string[] = [];
  try {
    for (const segment of segments.filter(Boolean)) {
      const decoded = decodeURIComponent(segment);
      if (decoded === "." || decoded === "..") return null;
      encoded.push(encodeURIComponent(decoded));
    }
  } catch {
    return null;
  }
  return encoded.join("/");
}

/**
 * Same-origin Cloudflare Pages proxy for the two fixed Binance API origins.
 * Only public read requests are accepted and no client credentials/cookies
 * are forwarded upstream.
 */
export async function proxyBinanceRequest(
  request: Request,
  path: string | readonly string[] | undefined,
  target: BinanceProxyTarget,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const sourceUrl = new URL(request.url);
  const config = TARGETS[target];
  const safePath = normalizedPath(path);
  if (safePath === null) {
    return new Response("Invalid upstream path", { status: 400 });
  }
  const upstreamUrl = new URL(
    `${config.prefix}/${safePath}`,
    config.origin,
  );
  upstreamUrl.search = sourceUrl.search;

  const upstreamHeaders = new Headers();
  const accept = request.headers.get("Accept");
  if (accept) upstreamHeaders.set("Accept", accept);

  const upstream = await fetcher(upstreamUrl, {
    method: request.method,
    headers: upstreamHeaders,
    redirect: "follow",
  });
  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete("Set-Cookie");
  responseHeaders.set("X-Content-Type-Options", "nosniff");

  return new Response(request.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
