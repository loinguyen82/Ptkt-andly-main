-- Corrective event-based news model. This migration preserves news_items and prior RPCs.
create table if not exists public.news_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique check (char_length(event_key) between 1 and 512),
  canonical_url text not null check (canonical_url ~ '^https://'),
  title text not null check (char_length(title) between 1 and 1000),
  summary text not null default '',
  source text not null default 'GDELT',
  language text not null default 'vi',
  published_at timestamptz not null,
  first_seen_at timestamptz not null default timezone('utc', now()),
  last_seen_at timestamptz not null default timezone('utc', now()),
  mention_count integer not null default 1 check (mention_count > 0),
  sentiment text not null default 'NEUTRAL' check (sentiment in ('BULLISH','BEARISH','NEUTRAL','MIXED')),
  ai_result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.news_event_symbols (
  event_id uuid not null references public.news_events(id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9]{2,20}$'),
  confidence numeric(4,3) not null default 1 check (confidence between 0 and 1),
  source text not null default 'normalized',
  created_at timestamptz not null default timezone('utc', now()),
  primary key (event_id, symbol)
);
create index if not exists news_events_published_idx on public.news_events (published_at desc);
create index if not exists news_event_symbols_symbol_idx on public.news_event_symbols (symbol, event_id);

alter table public.news_events enable row level security;
alter table public.news_event_symbols enable row level security;
drop policy if exists news_events_public_select on public.news_events;
create policy news_events_public_select on public.news_events for select to anon, authenticated using (true);
drop policy if exists news_event_symbols_public_select on public.news_event_symbols;
create policy news_event_symbols_public_select on public.news_event_symbols for select to anon, authenticated using (true);
grant select on public.news_events, public.news_event_symbols to anon, authenticated;

create or replace function public.news_upsert_events(p_events jsonb)
returns table(inserted_count integer, symbol_count integer)
language plpgsql security definer set search_path = public as $$
declare item jsonb; event_uuid uuid; inserted integer := 0; symbols integer := 0; symbol_value text;
begin
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 500 then raise exception 'INVALID_NEWS_EVENTS'; end if;
  for item in select * from jsonb_array_elements(p_events) loop
    insert into public.news_events(event_key, canonical_url, title, summary, source, language, published_at, last_seen_at, mention_count, sentiment, ai_result)
    values (trim(item->>'event_key'), trim(item->>'canonical_url'), trim(item->>'title'), coalesce(item->>'summary',''), coalesce(nullif(item->>'source',''),'GDELT'), coalesce(nullif(item->>'language',''),'vi'), (item->>'published_at')::timestamptz, timezone('utc', now()), greatest(1, coalesce((item->>'mention_count')::integer, 1)), coalesce(nullif(item->>'sentiment',''),'NEUTRAL'), coalesce(item->'ai_result','{}'::jsonb))
    on conflict (event_key) do update set title=excluded.title, summary=excluded.summary, last_seen_at=excluded.last_seen_at, mention_count=public.news_events.mention_count + excluded.mention_count, ai_result=excluded.ai_result
    returning id into event_uuid;
    inserted := inserted + 1;
    for symbol_value in select jsonb_array_elements_text(coalesce(item->'symbols','[]'::jsonb)) loop
      insert into public.news_event_symbols(event_id, symbol, confidence, source) values (event_uuid, upper(trim(symbol_value)), coalesce((item->>'symbol_confidence')::numeric, 1), 'normalized') on conflict (event_id, symbol) do update set confidence=greatest(public.news_event_symbols.confidence, excluded.confidence);
      symbols := symbols + 1;
    end loop;
  end loop;
  return query select inserted, symbols;
end; $$;
grant execute on function public.news_upsert_events(jsonb) to service_role;

create or replace function public.news_claim_events(p_limit integer default 20)
returns table(id uuid, title text, summary text, canonical_url text, published_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with candidates as (
    select e.id
    from public.news_events e
    where e.ai_result = '{}'::jsonb
    order by e.published_at desc
    for update skip locked
    limit greatest(1, least(coalesce(p_limit,20),100))
  )
  update public.news_events e
  set ai_result = jsonb_build_object('status', 'PROCESSING', 'claimed_at', timezone('utc', now())),
      updated_at = timezone('utc', now())
  from candidates c
  where e.id = c.id
  returning e.id, e.title, e.summary, e.canonical_url, e.published_at;
end;
$$;
create or replace function public.news_complete_event_enrichment(p_event_id uuid, p_ai_result jsonb)
returns void language sql security definer set search_path = public as $$ update public.news_events set ai_result = p_ai_result, sentiment = coalesce(nullif(upper(p_ai_result->>'sentiment'), ''), sentiment), summary = coalesce(nullif(p_ai_result->>'summary',''), summary), updated_at = timezone('utc',now()) where id = p_event_id; $$;
create or replace function public.news_fail_event_enrichment(p_event_id uuid, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.news_events
  set ai_result = jsonb_build_object('status', 'FAILED', 'error', left(coalesce(nullif(trim(p_error), ''), 'UNKNOWN_ERROR'), 1000)),
      updated_at = timezone('utc', now())
  where id = p_event_id and ai_result->>'status' = 'PROCESSING';
end;
$$;
grant execute on function public.news_claim_events(integer), public.news_complete_event_enrichment(uuid,jsonb), public.news_fail_event_enrichment(uuid,text) to service_role;

create or replace function public.get_news_feed(p_limit integer default 50, p_before timestamptz default null, p_symbol text default null)
returns table(id uuid, event_key text, canonical_url text, title text, summary text, source text, published_at timestamptz, mention_count integer, sentiment text, symbols text[])
language sql stable security invoker set search_path = public as $$
  select e.id, e.event_key, e.canonical_url, e.title, e.summary, e.source, e.published_at, e.mention_count, e.sentiment,
    coalesce(array_agg(s.symbol order by s.symbol) filter (where s.symbol is not null), '{}')
  from public.news_events e left join public.news_event_symbols s on s.event_id = e.id
  where (p_before is null or e.published_at < p_before) and (nullif(upper(trim(p_symbol)), '') is null or exists (select 1 from public.news_event_symbols fs where fs.event_id = e.id and fs.symbol = upper(trim(p_symbol))))
  group by e.id order by e.published_at desc limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

create or replace function public.get_news_symbol_counts(p_since timestamptz default timezone('utc', now()) - interval '24 hours')
returns table(symbol text, event_count bigint, mention_count bigint)
language sql stable security invoker set search_path = public as $$
  select s.symbol, count(distinct s.event_id), coalesce(sum(e.mention_count), 0)
  from public.news_event_symbols s join public.news_events e on e.id = s.event_id
  where e.published_at >= coalesce(p_since, timezone('utc', now()) - interval '24 hours')
  group by s.symbol order by count(distinct s.event_id) desc, s.symbol;
$$;

create or replace function public.get_news_scanner(p_since timestamptz default timezone('utc', now()) - interval '24 hours', p_limit integer default 50)
returns table(symbol text, event_count bigint, positive_count bigint, negative_count bigint, score numeric)
language sql stable security invoker set search_path = public as $$
  select s.symbol, count(distinct e.id), count(*) filter (where e.sentiment = 'BULLISH'), count(*) filter (where e.sentiment = 'BEARISH'),
    round((count(*) filter (where e.sentiment = 'BULLISH') - count(*) filter (where e.sentiment = 'BEARISH'))::numeric / greatest(count(distinct e.id), 1), 3)
  from public.news_event_symbols s join public.news_events e on e.id = s.event_id
  where e.published_at >= coalesce(p_since, timezone('utc', now()) - interval '24 hours')
  group by s.symbol order by 5 desc, 2 desc limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;
grant execute on function public.get_news_feed(integer, timestamptz, text), public.get_news_symbol_counts(timestamptz), public.get_news_scanner(timestamptz, integer) to anon, authenticated;
revoke all on function public.get_news_feed(integer, timestamptz, text), public.get_news_symbol_counts(timestamptz), public.get_news_scanner(timestamptz, integer) from public;
grant execute on function public.get_news_feed(integer, timestamptz, text), public.get_news_symbol_counts(timestamptz), public.get_news_scanner(timestamptz, integer) to anon, authenticated;
