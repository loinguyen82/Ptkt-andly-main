-- Align the browser RPCs and realtime publication with the event-based news engine.
drop function if exists public.get_news_feed(text, integer);
drop function if exists public.get_news_feed(integer, timestamptz, text);
create function public.get_news_feed(p_symbol text default null, p_limit integer default 50, p_before timestamptz default null)
returns table(id uuid, event_key text, canonical_url text, title text, summary text, source text, published_at timestamptz, mention_count integer, sentiment text, symbols text[])
language sql stable security invoker set search_path = public as $$
  select e.id, e.event_key, e.canonical_url, e.title, e.summary, e.source, e.published_at, e.mention_count, e.sentiment,
    coalesce(array_agg(s.symbol order by s.symbol) filter (where s.symbol is not null), '{}')
  from public.news_events e left join public.news_event_symbols s on s.event_id = e.id
  where (p_before is null or e.published_at < p_before)
    and (nullif(upper(trim(p_symbol)), '') is null or exists (
      select 1 from public.news_event_symbols fs where fs.event_id = e.id and fs.symbol = upper(trim(p_symbol))
    ))
  group by e.id
  order by e.published_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
$$;

drop function if exists public.get_news_symbol_counts(integer);
drop function if exists public.get_news_symbol_counts(timestamptz);
create function public.get_news_symbol_counts(p_since timestamptz default timezone('utc', now()) - interval '24 hours')
returns table(symbol text, event_count bigint, mention_count bigint)
language sql stable security invoker set search_path = public as $$
  select s.symbol, count(distinct s.event_id), coalesce(sum(e.mention_count), 0)
  from public.news_event_symbols s join public.news_events e on e.id = s.event_id
  where e.published_at >= coalesce(p_since, timezone('utc', now()) - interval '24 hours')
  group by s.symbol
  order by count(distinct s.event_id) desc, s.symbol;
$$;

revoke all on function public.get_news_feed(text, integer, timestamptz), public.get_news_symbol_counts(timestamptz) from public;
grant execute on function public.get_news_feed(text, integer, timestamptz), public.get_news_symbol_counts(timestamptz) to anon, authenticated, service_role;

do $$
begin
  begin
    alter publication supabase_realtime add table public.news_events;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.news_event_symbols;
  exception when duplicate_object then null;
  end;
end;
$$;
