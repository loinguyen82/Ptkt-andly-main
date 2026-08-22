import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { errorMessage, fetchText, json, requireCronSecret } from "../_shared/news/http.ts";
import { parseRss } from "../_shared/news/rss.ts";
import type { FeedSource } from "../_shared/news/types.ts";

Deno.serve(async (request) => {
  if (request.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });
  const unauthorized = requireCronSecret(request);
  if (unauthorized) return unauthorized;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { error: "SUPABASE_NOT_CONFIGURED" });
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: sources, error } = await supabase.from("news_sources").select("source_key,name,feed_url").eq("enabled", true).returns<FeedSource[]>();
  if (error) return json(500, { error: "SOURCE_QUERY_FAILED" });
  const results: Array<Record<string, unknown>> = [];
  for (const source of sources ?? []) {
    try {
      const items = await parseRss(await fetchText(source.feed_url));
      const { data, error: rpcError } = await supabase.rpc("news_upsert_items", { p_source_key: source.source_key, p_items: items });
      if (rpcError) throw new Error(rpcError.message);
      results.push({ source: source.source_key, fetched: items.length, result: data?.[0] ?? { inserted_count: 0, queued_count: 0 } });
    } catch (cause) {
      results.push({ source: source.source_key, error: errorMessage(cause) });
    }
  }
  return json(200, { sources: results, processed: results.length });
});
