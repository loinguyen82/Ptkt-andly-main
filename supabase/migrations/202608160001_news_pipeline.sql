-- Durable, provider-agnostic market-news pipeline.
-- Browsers have no table or RPC access; trusted Edge Functions use service_role.
create extension if not exists pgcrypto;

create table if not exists public.news_sources (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique check (source_key ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  name text not null check (char_length(name) between 1 and 160),
  feed_url text not null check (feed_url ~ '^https://'),
  enabled boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.news_items (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.news_sources(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 512),
  canonical_url text not null check (canonical_url ~ '^https://'),
  title text not null check (char_length(title) between 1 and 1000),
  summary text,
  published_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  content_hash text not null check (content_hash ~ '^[a-f0-9]{64}$'),
  enrichment_status text not null default 'PENDING'
    check (enrichment_status in ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'SKIPPED')),
  enrichment_attempts integer not null default 0 check (enrichment_attempts >= 0),
  enrichment_locked_at timestamptz,
  enrichment_locked_by text,
  enrichment_error text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (source_id, external_id)
);

create index if not exists news_items_enrichment_queue_idx on public.news_items (enrichment_status, published_at desc, created_at desc);
create index if not exists news_items_published_at_idx on public.news_items (published_at desc nulls last);
create unique index if not exists news_items_source_content_hash_uidx on public.news_items (source_id, content_hash);

create table if not exists public.news_enrichments (
  news_item_id uuid primary key references public.news_items(id) on delete cascade,
  provider text not null check (char_length(provider) between 1 and 80),
  model text not null check (char_length(model) between 1 and 160),
  language text not null default 'und' check (language ~ '^[a-z]{2,8}(-[A-Z]{2})?$'),
  summary text not null check (char_length(summary) between 1 and 4000),
  sentiment text not null check (sentiment in ('BULLISH', 'BEARISH', 'NEUTRAL', 'MIXED')),
  relevance numeric(4,3) not null check (relevance between 0 and 1),
  symbols text[] not null default '{}' check (cardinality(symbols) <= 30),
  topics text[] not null default '{}' check (cardinality(topics) <= 20),
  rationale text,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.news_sources enable row level security;
alter table public.news_items enable row level security;
alter table public.news_enrichments enable row level security;
revoke all on table public.news_sources, public.news_items, public.news_enrichments from anon, authenticated;

create or replace function public.news_touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := timezone('utc', now()); return new; end;
$$;

drop trigger if exists news_sources_touch_updated_at on public.news_sources;
create trigger news_sources_touch_updated_at before update on public.news_sources for each row execute function public.news_touch_updated_at();
drop trigger if exists news_items_touch_updated_at on public.news_items;
create trigger news_items_touch_updated_at before update on public.news_items for each row execute function public.news_touch_updated_at();
drop trigger if exists news_enrichments_touch_updated_at on public.news_enrichments;
create trigger news_enrichments_touch_updated_at before update on public.news_enrichments for each row execute function public.news_touch_updated_at();

create or replace function public.news_upsert_items(p_source_key text, p_items jsonb)
returns table(inserted_count integer, queued_count integer)
language plpgsql security definer set search_path = public as $$
declare source_uuid uuid;
begin
  if trim(coalesce(p_source_key, '')) !~ '^[a-z0-9][a-z0-9_-]{0,79}$' or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'INVALID_NEWS_INGEST' using errcode = '22023';
  end if;
  select id into source_uuid from public.news_sources where source_key = trim(p_source_key) and enabled;
  if source_uuid is null then raise exception 'NEWS_SOURCE_NOT_FOUND' using errcode = '22023'; end if;
  with input as (
    select trim(item->>'external_id') external_id, trim(item->>'canonical_url') canonical_url, trim(item->>'title') title,
      nullif(trim(item->>'summary'), '') summary, nullif(trim(item->>'published_at'), '')::timestamptz published_at,
      coalesce(item->'raw', '{}'::jsonb) raw, trim(item->>'content_hash') content_hash
    from jsonb_array_elements(p_items) item
  ), valid as (
    select * from input where char_length(external_id) between 1 and 512 and canonical_url ~ '^https://'
      and char_length(title) between 1 and 1000 and content_hash ~ '^[a-f0-9]{64}$'
  ), upserted as (
    insert into public.news_items (source_id, external_id, canonical_url, title, summary, published_at, raw, content_hash)
    select source_uuid, external_id, canonical_url, title, summary, published_at, raw, content_hash from valid
    on conflict (source_id, external_id) do update set canonical_url = excluded.canonical_url, title = excluded.title,
      summary = excluded.summary, published_at = excluded.published_at, raw = excluded.raw, content_hash = excluded.content_hash,
      enrichment_status = case when public.news_items.content_hash <> excluded.content_hash then 'PENDING' else public.news_items.enrichment_status end,
      enrichment_error = case when public.news_items.content_hash <> excluded.content_hash then null else public.news_items.enrichment_error end
    returning (xmax = 0) as inserted, enrichment_status
  ) select count(*) filter (where inserted)::integer, count(*) filter (where enrichment_status = 'PENDING')::integer into inserted_count, queued_count from upserted;
  return next;
end;
$$;

create or replace function public.news_claim_enrichment(p_worker_id text, p_limit integer default 20)
returns setof public.news_items
language plpgsql security definer set search_path = public as $$
begin
  if char_length(trim(coalesce(p_worker_id, ''))) not between 1 and 120 or p_limit not between 1 and 100 then
    raise exception 'INVALID_ENRICHMENT_CLAIM' using errcode = '22023';
  end if;
  return query with candidates as (
    select id from public.news_items where enrichment_status = 'PENDING'
      or (enrichment_status = 'PROCESSING' and enrichment_locked_at < timezone('utc', now()) - interval '15 minutes')
    order by published_at desc nulls last, created_at desc for update skip locked limit p_limit
  ) update public.news_items n set enrichment_status = 'PROCESSING', enrichment_attempts = n.enrichment_attempts + 1,
    enrichment_locked_at = timezone('utc', now()), enrichment_locked_by = trim(p_worker_id), enrichment_error = null
    from candidates where n.id = candidates.id returning n.*;
end;
$$;

create or replace function public.news_complete_enrichment(p_item_id uuid, p_worker_id text, p_provider text, p_model text, p_payload jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare item_row public.news_items%rowtype;
begin
  if p_item_id is null or char_length(trim(coalesce(p_worker_id, ''))) not between 1 and 120 or char_length(trim(coalesce(p_provider, ''))) not between 1 and 80
    or char_length(trim(coalesce(p_model, ''))) not between 1 and 160 or jsonb_typeof(p_payload) <> 'object' then raise exception 'INVALID_NEWS_ENRICHMENT' using errcode = '22023'; end if;
  select * into item_row from public.news_items where id = p_item_id for update;
  if not found or item_row.enrichment_status <> 'PROCESSING' or item_row.enrichment_locked_by <> trim(p_worker_id) then raise exception 'NEWS_ENRICHMENT_LEASE_LOST' using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_payload->>'summary', ''))) not between 1 and 4000 or upper(coalesce(p_payload->>'sentiment', '')) not in ('BULLISH', 'BEARISH', 'NEUTRAL', 'MIXED')
    or coalesce((p_payload->>'relevance')::numeric, -1) not between 0 and 1 then raise exception 'INVALID_NEWS_ENRICHMENT_PAYLOAD' using errcode = '22023'; end if;
  insert into public.news_enrichments (news_item_id, provider, model, language, summary, sentiment, relevance, symbols, topics, rationale, raw)
  values (p_item_id, trim(p_provider), trim(p_model), coalesce(nullif(trim(p_payload->>'language'), ''), 'und'), trim(p_payload->>'summary'), upper(p_payload->>'sentiment'),
    (p_payload->>'relevance')::numeric, coalesce(array(select jsonb_array_elements_text(coalesce(p_payload->'symbols', '[]'::jsonb))), '{}'),
    coalesce(array(select jsonb_array_elements_text(coalesce(p_payload->'topics', '[]'::jsonb))), '{}'), nullif(trim(p_payload->>'rationale'), ''), p_payload)
  on conflict (news_item_id) do update set provider = excluded.provider, model = excluded.model, language = excluded.language, summary = excluded.summary,
    sentiment = excluded.sentiment, relevance = excluded.relevance, symbols = excluded.symbols, topics = excluded.topics, rationale = excluded.rationale, raw = excluded.raw;
  update public.news_items set enrichment_status = 'COMPLETED', enrichment_locked_at = null, enrichment_locked_by = null, enrichment_error = null where id = p_item_id;
end;
$$;

create or replace function public.news_fail_enrichment(p_item_id uuid, p_worker_id text, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_item_id is null or char_length(trim(coalesce(p_worker_id, ''))) not between 1 and 120 then raise exception 'INVALID_NEWS_ENRICHMENT' using errcode = '22023'; end if;
  update public.news_items set enrichment_status = case when enrichment_attempts >= 3 then 'FAILED' else 'PENDING' end, enrichment_locked_at = null,
    enrichment_locked_by = null, enrichment_error = left(nullif(trim(p_error), ''), 1000)
  where id = p_item_id and enrichment_status = 'PROCESSING' and enrichment_locked_by = trim(p_worker_id);
  if not found then raise exception 'NEWS_ENRICHMENT_LEASE_LOST' using errcode = '22023'; end if;
end;
$$;

create or replace function public.get_news_feed(p_symbol text default null, p_limit integer default 50)
returns table(id uuid, title text, summary text, source text, url text, published_at timestamptz, symbols text[], sentiment text, topics text[], relevance numeric, enrichment_status text)
language sql security definer set search_path = public as $$
  select n.id, n.title, coalesce(e.summary, n.summary), s.name, n.canonical_url, n.published_at, coalesce(e.symbols, '{}'), e.sentiment, coalesce(e.topics, '{}'), coalesce(e.relevance, 0), n.enrichment_status
  from public.news_items n join public.news_sources s on s.id = n.source_id left join public.news_enrichments e on e.news_item_id = n.id
  where n.enrichment_status = 'COMPLETED' and (p_symbol is null or upper(trim(p_symbol)) = any(coalesce(e.symbols, '{}')))
  order by n.published_at desc nulls last, n.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

create or replace function public.get_news_symbol_counts(p_limit integer default 30)
returns table(symbol text, count bigint)
language sql security definer set search_path = public as $$
  select upper(symbol), count(*) from public.news_enrichments e cross join unnest(e.symbols) symbol
  join public.news_items n on n.id = e.news_item_id where n.enrichment_status = 'COMPLETED'
  group by upper(symbol) order by count(*) desc, upper(symbol) limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;

revoke all on function public.news_upsert_items(text, jsonb), public.news_claim_enrichment(text, integer), public.news_complete_enrichment(uuid, text, text, text, jsonb), public.news_fail_enrichment(uuid, text, text), public.get_news_feed(text, integer), public.get_news_symbol_counts(integer) from public, anon, authenticated;
grant execute on function public.news_upsert_items(text, jsonb), public.news_claim_enrichment(text, integer), public.news_complete_enrichment(uuid, text, text, text, jsonb), public.news_fail_enrichment(uuid, text, text) to service_role;
grant execute on function public.get_news_feed(text, integer), public.get_news_symbol_counts(integer) to anon, authenticated, service_role;

-- The UI listens for inserts/updates and refreshes through the read RPC.
 do $$
begin
  begin
    alter publication supabase_realtime add table public.news_items;
  exception when duplicate_object then null;
  end;
end;
$$;
