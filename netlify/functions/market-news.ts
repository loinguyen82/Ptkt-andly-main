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
  const response = await onRequest({
    request,
    env: {
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
      VIETAPI_API_KEY: process.env.VIETAPI_API_KEY,
      NEWS_TRANSLATION_MODEL: process.env.NEWS_TRANSLATION_MODEL,
    },
  });
  const result = await netlifyResponseFromWeb(response);
  return { ...result, body: result.body ?? "" };
};

export default { handler };
