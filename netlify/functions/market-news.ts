import { onRequest } from "../../functions/api/market-news";
import {
  netlifyEventToRequest,
  netlifyResponseFromWeb,
  type NetlifyHttpEvent,
} from "../../src/server/netlify-http";

type NetlifyResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export const handler = async (event: NetlifyHttpEvent): Promise<NetlifyResponse> => {
  const request = netlifyEventToRequest(event, {
    fallbackPath: "/api/market-news",
  });
  const response = await onRequest({ request });
  const result = await netlifyResponseFromWeb(response);
  return { ...result, body: result.body ?? "" };
};

export default { handler };
