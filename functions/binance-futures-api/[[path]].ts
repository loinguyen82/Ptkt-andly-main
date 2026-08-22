import { proxyBinanceRequest } from "../../src/cloudflare-binance-proxy";

type PagesContext = {
  request: Request;
  params: {
    path?: string | string[];
  };
};

export function onRequest(context: PagesContext): Promise<Response> {
  return proxyBinanceRequest(
    context.request,
    context.params.path,
    "FUTURES",
  );
}
