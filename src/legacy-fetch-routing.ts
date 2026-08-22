import type { FuturesPairDescriptor } from "./futures-universe";
import { resolveRuntimeProxyPath } from "./runtime-proxy-path";

type FuturesSymbolLike =
  | string
  | Pick<FuturesPairDescriptor, "symbol">;

function currentOrigin() {
  return globalThis.location?.origin ?? "https://example.test";
}

function toUrl(requestUrl: string) {
  return new URL(requestUrl, currentOrigin());
}

function toRequestTarget(url: URL) {
  return url.origin === currentOrigin()
    ? `${url.pathname}${url.search}`
    : url.toString();
}

function normalizeSymbols(futuresSymbols: readonly FuturesSymbolLike[]) {
  return futuresSymbols.map((entry) => (
    typeof entry === "string" ? entry : entry.symbol
  ).toUpperCase());
}

export function shouldRouteLegacySpotRequestToFutures(
  requestUrl: string,
  futuresSymbols: readonly FuturesSymbolLike[],
) {
  const url = toUrl(requestUrl);
  if (
    url.pathname !== "/binance-api/klines"
    && url.pathname !== "/binance-api/ticker/24hr"
  ) return false;

  const symbols = normalizeSymbols(futuresSymbols);
  const requestedSymbol = url.searchParams.get("symbol")?.toUpperCase();
  if (requestedSymbol) return symbols.includes(requestedSymbol);

  return url.pathname === "/binance-api/ticker/24hr" && symbols.length > 0;
}

export function rewriteLegacySpotRequestToFutures(
  requestUrl: string,
  futuresSymbols: readonly FuturesSymbolLike[],
) {
  if (!shouldRouteLegacySpotRequestToFutures(requestUrl, futuresSymbols)) {
    return requestUrl;
  }

  const url = toUrl(requestUrl);
  const futuresBase = new URL(
    resolveRuntimeProxyPath("/binance-futures-api"),
    currentOrigin(),
  );
  const routedUrl = new URL(futuresBase.toString());
  routedUrl.pathname = `${futuresBase.pathname}${url.pathname.slice("/binance-api".length)}`;
  routedUrl.search = url.search;
  return toRequestTarget(routedUrl);
}
