import type { ClaimedNewsItem, NewsEnrichment } from "./types.ts";

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["language", "title_vi", "summary", "sentiment", "relevance", "symbols", "topics"],
  properties: {
    language: { type: "string" },
    title_vi: { type: "string" },
    summary: { type: "string" },
    sentiment: { type: "string", enum: ["BULLISH", "BEARISH", "NEUTRAL", "MIXED"] },
    relevance: { type: "number" },
    symbols: { type: "array", items: { type: "string" } },
    topics: { type: "array", items: { type: "string" } },
    rationale: { type: "string" },
  },
};

export interface AiProvider {
  provider: string;
  model: string;
  enrich(item: ClaimedNewsItem): Promise<NewsEnrichment>;
}

function parse(value: unknown): NewsEnrichment {
  if (!value || typeof value !== "object") throw new Error("AI_INVALID_RESPONSE");
  const result = value as Record<string, unknown>;
  if (typeof result.language !== "string" || typeof result.title_vi !== "string" || typeof result.summary !== "string" || !["BULLISH", "BEARISH", "NEUTRAL", "MIXED"].includes(String(result.sentiment)) || typeof result.relevance !== "number" || !Array.isArray(result.symbols) || !Array.isArray(result.topics)) throw new Error("AI_INVALID_RESPONSE");
  const titleVi = result.title_vi.trim();
  if (!titleVi) throw new Error("AI_INVALID_RESPONSE");
  return {
    language: result.language.trim() || "unknown",
    title_vi: titleVi,
    summary: result.summary.trim(),
    sentiment: result.sentiment as NewsEnrichment["sentiment"],
    relevance: Math.max(0, Math.min(1, result.relevance)),
    symbols: result.symbols.filter((v): v is string => typeof v === "string").slice(0, 30),
    topics: result.topics.filter((v): v is string => typeof v === "string").slice(0, 20),
    ...(typeof result.rationale === "string" ? { rationale: result.rationale } : {}),
  };
}

export function createAiProvider(): AiProvider {
  const endpoint = Deno.env.get("NEWS_AI_ENDPOINT")?.trim();
  const apiKey = Deno.env.get("NEWS_AI_API_KEY")?.trim();
  const provider = Deno.env.get("NEWS_AI_PROVIDER")?.trim() || "openai-compatible";
  const model = Deno.env.get("NEWS_AI_MODEL")?.trim() || "unspecified";
  if (!endpoint || !apiKey) throw new Error("NEWS_AI_NOT_CONFIGURED");
  return {
    provider,
    model,
    async enrich(item) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ model, response_format: { type: "json_schema", json_schema: { name: "news_enrichment", strict: true, schema } }, messages: [
          {
            role: "system",
            content: "Enrich market-news facts without inventing facts. Detect the source language in `language`. Return `title_vi` as a faithful, natural Vietnamese translation of the title and `summary` as a concise Vietnamese rendering of the supplied summary. If the source is already Vietnamese, lightly normalize it without changing meaning. Preserve trading tickers, proper names, company names, numbers, dates, prices and standard finance terms such as ETF, CPI, FOMC, Fed, BTC, ETH and XAU. Also return market sentiment, relevance 0..1, mentioned trading symbols and topics.",
          },
          { role: "user", content: JSON.stringify({ title: item.title, summary: item.summary, url: item.canonical_url, published_at: item.published_at }) },
        ] }),
      });
      if (!response.ok) throw new Error(`AI_UPSTREAM_${response.status}`);
      const json = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const content = json.choices?.[0]?.message?.content;
      if (!content) throw new Error("AI_EMPTY_RESPONSE");
      return parse(JSON.parse(content));
    },
  };
}
