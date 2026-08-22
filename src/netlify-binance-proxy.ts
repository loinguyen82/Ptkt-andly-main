import {
  type BinanceProxyTarget,
  proxyBinanceRequest,
} from "./cloudflare-binance-proxy";
import {
  netlifyEventToRequest,
  netlifyResponseFromWeb,
  type NetlifyHttpEvent,
} from "./server/netlify-http";

type NetlifyPathParameters = {
  splat?: string | null;
};

type NetlifyRequestEvent = NetlifyHttpEvent & {
  pathParameters?: NetlifyPathParameters | null;
};

export type NetlifyProxyResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body?: string;
  isBase64Encoded: false;
};

function splitPath(value: string | null | undefined): string[] {
  return value
    ? value.split("/").map((segment) => segment.trim()).filter(Boolean)
    : [];
}

function extractProxyPath(
  event: NetlifyRequestEvent,
  functionName: string,
): string[] {
  const splat = event.pathParameters?.splat;
  if (typeof splat === "string" && splat.trim()) {
    return splitPath(splat);
  }

  const path = event.path?.trim();
  const functionPrefix = `/.netlify/functions/${functionName}/`;
  if (path?.startsWith(functionPrefix)) {
    return splitPath(path.slice(functionPrefix.length));
  }

  return [];
}

export async function handleNetlifyProxy(
  event: unknown,
  target: BinanceProxyTarget,
  functionName: string,
  fetcher: typeof fetch = fetch,
): Promise<NetlifyProxyResponse> {
  const requestEvent = (event ?? {}) as NetlifyRequestEvent;
  const request = netlifyEventToRequest(requestEvent, {
    fallbackOrigin: "https://example.netlify.app",
  });

  const response = await proxyBinanceRequest(
    request,
    extractProxyPath(requestEvent, functionName),
    target,
    fetcher,
  );

  const serialized = await netlifyResponseFromWeb(response, {
    omitBody: request.method === "HEAD",
    includeBase64Flag: true,
  });
  return {
    statusCode: serialized.statusCode,
    headers: serialized.headers,
    ...(serialized.body === undefined ? {} : { body: serialized.body }),
    isBase64Encoded: false,
  };
}
