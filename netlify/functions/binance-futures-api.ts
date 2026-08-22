import { handleNetlifyProxy } from "../../src/netlify-binance-proxy";

export const handler = async (event: unknown) => {
  return handleNetlifyProxy(event, "FUTURES", "binance-futures-api");
};
