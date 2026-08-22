-- Immutable, compact lifecycle events for Four Tab trade plans.
create table if not exists public.trade_plan_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  event_key text not null check (char_length(event_key) between 12 and 160),
  plan_key text not null check (char_length(plan_key) between 8 and 160),
  symbol text not null check (symbol ~ '^[A-Z0-9_]{2,40}$'),
  timeframe text not null check (char_length(timeframe) between 1 and 20),
  as_of_close_time bigint not null check (as_of_close_time >= 0),
  payload jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, event_key)
);

create index if not exists trade_plan_events_owner_created_idx
  on public.trade_plan_events (owner_id, created_at desc);

alter table public.trade_plan_events enable row level security;
revoke all on table public.trade_plan_events from anon, authenticated;

create or replace function public.trade_plan_record_event(
  p_user_id uuid,
  p_workspace_key text,
  p_event_key text,
  p_plan_key text,
  p_symbol text,
  p_timeframe text,
  p_as_of_close_time bigint,
  p_payload jsonb
)
returns setof public.trade_plan_events
language plpgsql
security definer
set search_path = public
as $$
declare
  workspace_id uuid;
  saved public.trade_plan_events;
begin
  if p_user_id is null
    or char_length(trim(coalesce(p_workspace_key, ''))) not between 1 and 160
    or char_length(trim(coalesce(p_event_key, ''))) not between 12 and 160
    or char_length(trim(coalesce(p_plan_key, ''))) not between 8 and 160
    or trim(coalesce(p_symbol, '')) !~ '^[A-Z0-9_]{2,40}$'
    or char_length(trim(coalesce(p_timeframe, ''))) not between 1 and 20
    or p_as_of_close_time is null or p_as_of_close_time < 0
    or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INVALID_PLAN_EVENT' using errcode = '22023';
  end if;

  workspace_id := public.sidekick_get_or_create_workspace(p_user_id, trim(p_workspace_key));
  insert into public.trade_plan_events (
    owner_id, workspace_id, event_key, plan_key, symbol, timeframe, as_of_close_time, payload
  ) values (
    p_user_id, workspace_id, trim(p_event_key), trim(p_plan_key), upper(trim(p_symbol)), trim(p_timeframe), p_as_of_close_time, p_payload
  ) on conflict (owner_id, event_key) do update set event_key = excluded.event_key
  returning * into saved;

  delete from public.trade_plan_events
  where id in (
    select id from public.trade_plan_events
    where owner_id = p_user_id
    order by created_at desc, id desc
    offset 30
  );

  return next saved;
end;
$$;

revoke all on function public.trade_plan_record_event(uuid, text, text, text, text, text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.trade_plan_record_event(uuid, text, text, text, text, text, bigint, jsonb) to service_role;
