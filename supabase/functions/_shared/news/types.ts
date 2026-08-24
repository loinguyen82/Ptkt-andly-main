export interface FeedSource {
  source_key: string;
  name: string;
  feed_url: string;
}

export interface NewsItemInput {
  external_id: string;
  canonical_url: string;
  title: string;
  summary?: string;
  published_at?: string;
  raw: Record<string, unknown>;
  content_hash: string;
}

export interface ClaimedNewsItem {
  id: string;
  title: string;
  summary: string | null;
  canonical_url: string;
  published_at: string | null;
}

export interface NewsEnrichment {
  language: string;
  title_vi: string;
  summary: string;
  sentiment: "BULLISH" | "BEARISH" | "NEUTRAL" | "MIXED";
  relevance: number;
  symbols: string[];
  topics: string[];
  rationale?: string;
}
