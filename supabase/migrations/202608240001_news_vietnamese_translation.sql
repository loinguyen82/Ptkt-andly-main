-- Persist Vietnamese news text separately so source text remains auditable.
alter table public.news_events
  add column if not exists title_vi text,
  add column if not exists summary_vi text;

comment on column public.news_events.title_vi is 'Faithful Vietnamese rendering of the original news title.';
comment on column public.news_events.summary_vi is 'Vietnamese rendering/summary generated from the original news summary.';

-- Existing AI enrichments already contain a detected source language. Avoid
-- spending another model call when that enrichment says the source is Vietnamese.
update public.news_events
set title_vi = coalesce(title_vi, title),
    summary_vi = coalesce(summary_vi, summary)
where title_vi is null
  and lower(coalesce(nullif(ai_result->>'language', ''), '')) in ('vi', 'vi-vn', 'vietnamese');

-- Re-enrich recent rows that do not yet have Vietnamese text. Older source text
-- stays intact and can be translated later if it re-enters the active feed.
update public.news_events
set ai_result = '{}'::jsonb,
    updated_at = timezone('utc', now())
where title_vi is null
  and published_at >= timezone('utc', now()) - interval '7 days'
  and coalesce(ai_result->>'status', '') <> 'PROCESSING';

create or replace function public.news_complete_event_enrichment(p_event_id uuid, p_ai_result jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  update public.news_events
  set ai_result = p_ai_result,
      language = coalesce(nullif(trim(p_ai_result->>'language'), ''), language),
      sentiment = coalesce(nullif(upper(p_ai_result->>'sentiment'), ''), sentiment),
      title_vi = coalesce(nullif(trim(p_ai_result->>'title_vi'), ''), title_vi, title),
      summary_vi = coalesce(nullif(trim(p_ai_result->>'summary'), ''), summary_vi, summary),
      updated_at = timezone('utc', now())
  where id = p_event_id;
$$;

grant execute on function public.news_complete_event_enrichment(uuid, jsonb) to service_role;

-- Keep the public RPC contract stable: callers still receive title/summary, but
-- those fields now prefer the persisted Vietnamese copy when it exists.
create or replace function public.get_news_feed(
  p_symbol text default null,
  p_limit integer default 50,
  p_before timestamptz default null
)
returns table(
  id uuid,
  event_key text,
  canonical_url text,
  title text,
  summary text,
  source text,
  published_at timestamptz,
  mention_count integer,
  sentiment text,
  symbols text[]
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    e.id,
    e.event_key,
    e.canonical_url,
    coalesce(nullif(e.title_vi, ''), e.title) as title,
    coalesce(nullif(e.summary_vi, ''), e.summary) as summary,
    e.source,
    e.published_at,
    e.mention_count,
    e.sentiment,
    coalesce(array_agg(s.symbol order by s.symbol) filter (where s.symbol is not null), '{}')
  from public.news_events e
  left join public.news_event_symbols s on s.event_id = e.id
  where (p_before is null or e.published_at < p_before)
    and (nullif(upper(trim(p_symbol)), '') is null or exists (
      select 1
      from public.news_event_symbols fs
      where fs.event_id = e.id
        and fs.symbol = upper(trim(p_symbol))
    ))
  group by e.id
  order by e.published_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

revoke all on function public.get_news_feed(text, integer, timestamptz) from public;
grant execute on function public.get_news_feed(text, integer, timestamptz) to anon, authenticated, service_role;
