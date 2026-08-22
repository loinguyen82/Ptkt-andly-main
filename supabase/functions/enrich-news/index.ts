import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createAiProvider } from "../_shared/news/ai.ts";
import { errorMessage, json, requireCronSecret } from "../_shared/news/http.ts";
import type { ClaimedNewsItem } from "../_shared/news/types.ts";

interface ClaimedNewsEvent extends ClaimedNewsItem {
  published_at: string;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });
  const unauthorized = requireCronSecret(request);
  if (unauthorized) return unauthorized;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { error: "SUPABASE_NOT_CONFIGURED" });
  const provider = createAiProvider();
  const limit = Math.max(1, Math.min(100, Number(new URL(request.url).searchParams.get("limit") ?? "20")));
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: claimed, error } = await supabase.rpc("news_claim_events", { p_limit: limit }).returns<ClaimedNewsEvent[]>();
  if (error) return json(500, { error: "CLAIM_FAILED" });
  let completed = 0;
  const failures: Array<{ id: string; error: string }> = [];
  for (const item of claimed ?? []) {
    try {
      const enrichment = await provider.enrich(item);
      const { error: completeError } = await supabase.rpc("news_complete_event_enrichment", { p_event_id: item.id, p_ai_result: enrichment });
      if (completeError) throw new Error(completeError.message);
      completed += 1;
    } catch (cause) {
      const message = errorMessage(cause);
      await supabase.rpc("news_fail_event_enrichment", { p_event_id: item.id, p_error: message });
      failures.push({ id: item.id, error: message });
    }
  }
  return json(200, { claimed: claimed?.length ?? 0, completed, failures });
});
