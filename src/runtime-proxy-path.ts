const UPSTREAM_BASE_URL: Record<string, string> = {
  "/binance-futures-api": "https://fapi.binance.com/fapi/v1",
  "/binance-api": "https://data-api.binance.vision/api/v3",
};

function normalizeBasePath(basePath: string): string {
  return basePath.startsWith("/") ? basePath : `/${basePath}`;
}

/**
 * Binance rejects both of our hosts' serverless proxies: Cloudflare's edge IPs
 * are blocked by the CDN in front of the API (403), and Netlify's Lambda region
 * is geo-restricted (451). The browser itself is not blocked and Binance sends
 * `Access-Control-Allow-Origin: *`, so in production we address the API
 * directly rather than pay a round trip that can only fail.
 *
 * Vite's dev server proxies these paths locally, where requests originate from
 * the developer's own machine, so the same-origin route is kept there.
 */
export function resolveRuntimeProxyPath(basePath: string): string {
  const path = normalizeBasePath(basePath);
  if (isLocalDevHost()) return path;
  return UPSTREAM_BASE_URL[path] ?? path;
}

function isLocalDevHost(): boolean {
  const hostname = globalThis.location?.hostname;
  // Non-browser callers (tests, SSR) keep the same-origin route.
  if (!hostname) return true;
  return hostname === "localhost"
    || hostname === "127.0.0.1"
    || hostname === "[::1]"
    || hostname.endsWith(".local")
    || /^192\.168\./.test(hostname)
    || /^10\./.test(hostname);
}
