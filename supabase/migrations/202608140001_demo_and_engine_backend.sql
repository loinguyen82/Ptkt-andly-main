-- SpiderTrade backend for paper Futures and immutable engine snapshots.
-- Apply this file in the Supabase SQL editor (or with `supabase db push`).

create extension if not exists pgcrypto;

create table if not exists public.demo_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  state jsonb not null default jsonb_build_object(
    'version', 1,
    'availableBalance', 10000,
    'positions', jsonb_build_array(),
    'openOrders', jsonb_build_array(),
    'trades', jsonb_build_array(),
    'markPrices', jsonb_build_object(),
    'nextSequence', 1
  ),
  state_version bigint not null default 0 check (state_version >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.demo_events (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.demo_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('ORDER', 'CANCEL', 'CLOSE', 'TICK', 'RESET')),
  idempotency_key text not null,
  payload jsonb not null default '{}'::jsonb,
  state_version bigint not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (user_id, idempotency_key)
);

create index if not exists demo_events_account_created_idx
  on public.demo_events (account_id, created_at desc);

create table if not exists public.engine_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  engine_id text not null check (char_length(engine_id) between 1 and 80),
  engine_version text not null check (char_length(engine_version) between 1 and 80),
  symbol text not null check (symbol ~ '^[A-Z0-9_]{2,40}$'),
  timeframe text not null check (char_length(timeframe) between 1 and 20),
  snapshot_id text not null check (char_length(snapshot_id) between 1 and 240),
  as_of_close_time bigint not null check (as_of_close_time >= 0),
  input_fingerprint text,
  payload jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (user_id, engine_id, snapshot_id)
);

create index if not exists engine_snapshots_lookup_idx
  on public.engine_snapshots (user_id, symbol, timeframe, engine_id, as_of_close_time desc);

alter table public.demo_accounts enable row level security;
alter table public.demo_events enable row level security;
alter table public.engine_snapshots enable row level security;

revoke all on table public.demo_accounts, public.demo_events, public.engine_snapshots from anon;
revoke all on table public.demo_accounts, public.demo_events, public.engine_snapshots from authenticated;
grant select on table public.demo_accounts, public.demo_events, public.engine_snapshots to authenticated;

drop policy if exists demo_accounts_owner_select on public.demo_accounts;
create policy demo_accounts_owner_select on public.demo_accounts
  for select to authenticated using (user_id = auth.uid());

drop policy if exists demo_events_owner_select on public.demo_events;
create policy demo_events_owner_select on public.demo_events
  for select to authenticated using (user_id = auth.uid());

drop policy if exists engine_snapshots_owner_select on public.engine_snapshots;
create policy engine_snapshots_owner_select on public.engine_snapshots
  for select to authenticated using (user_id = auth.uid());

create or replace function public.demo_get_or_create_account(p_user_id uuid)
returns setof public.demo_accounts
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := p_user_id;
begin
  if current_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  insert into public.demo_accounts (user_id)
  values (current_user_id)
  on conflict (user_id) do nothing;

  return query
    select * from public.demo_accounts where user_id = current_user_id;
end;
$$;

revoke all on function public.demo_get_or_create_account(uuid) from public, anon, authenticated;
grant execute on function public.demo_get_or_create_account(uuid) to service_role;

create or replace function public.demo_commit_state(
  p_user_id uuid,
  p_state jsonb,
  p_expected_version bigint,
  p_event_type text,
  p_idempotency_key text,
  p_payload jsonb default '{}'::jsonb
)
returns setof public.demo_accounts
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := p_user_id;
  current_account public.demo_accounts;
  next_version bigint;
begin
  if current_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_expected_version is null or p_expected_version < 0 then
    raise exception 'INVALID_EXPECTED_VERSION' using errcode = '22023';
  end if;
  if p_event_type not in ('ORDER', 'CANCEL', 'CLOSE', 'TICK', 'RESET') then
    raise exception 'INVALID_EVENT_TYPE' using errcode = '22023';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 or char_length(p_idempotency_key) > 160 then
    raise exception 'INVALID_IDEMPOTENCY_KEY' using errcode = '22023';
  end if;
  if jsonb_typeof(p_state) <> 'object' then
    raise exception 'INVALID_DEMO_STATE' using errcode = '22023';
  end if;

  select * into current_account
    from public.demo_accounts
    where user_id = current_user_id
    for update;

  if current_account.id is null then
    raise exception 'DEMO_ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- Retrying an idempotent request is safe and returns the current state.
  if exists (
    select 1 from public.demo_events
    where user_id = current_user_id and idempotency_key = p_idempotency_key
  ) then
    return next current_account;
    return;
  end if;

  if current_account.state_version <> p_expected_version then
    raise exception 'DEMO_VERSION_CONFLICT' using errcode = '40001';
  end if;

  next_version := current_account.state_version + 1;
  update public.demo_accounts
    set state = p_state,
        state_version = next_version,
        updated_at = timezone('utc', now())
    where id = current_account.id
    returning * into current_account;

  insert into public.demo_events (account_id, user_id, event_type, idempotency_key, payload, state_version)
  values (current_account.id, current_user_id, p_event_type, p_idempotency_key, coalesce(p_payload, '{}'::jsonb), next_version);

  return next current_account;
end;
$$;

revoke all on function public.demo_commit_state(uuid, jsonb, bigint, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.demo_commit_state(uuid, jsonb, bigint, text, text, jsonb) to service_role;

create or replace function public.record_engine_snapshot(
  p_user_id uuid,
  p_engine_id text,
  p_engine_version text,
  p_symbol text,
  p_timeframe text,
  p_snapshot_id text,
  p_as_of_close_time bigint,
  p_input_fingerprint text,
  p_payload jsonb
)
returns setof public.engine_snapshots
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := p_user_id;
  snapshot public.engine_snapshots;
begin
  if current_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_engine_id is null or p_engine_version is null or p_symbol is null or p_timeframe is null or p_snapshot_id is null or p_payload is null then
    raise exception 'INVALID_ENGINE_SNAPSHOT' using errcode = '22023';
  end if;
  insert into public.engine_snapshots (
    user_id, engine_id, engine_version, symbol, timeframe, snapshot_id,
    as_of_close_time, input_fingerprint, payload
  ) values (
    current_user_id, upper(trim(p_engine_id)), trim(p_engine_version), upper(trim(p_symbol)), trim(p_timeframe), trim(p_snapshot_id),
    p_as_of_close_time, nullif(trim(p_input_fingerprint), ''), p_payload
  )
  on conflict (user_id, engine_id, snapshot_id) do update set
    engine_version = excluded.engine_version,
    symbol = excluded.symbol,
    timeframe = excluded.timeframe,
    as_of_close_time = excluded.as_of_close_time,
    input_fingerprint = excluded.input_fingerprint,
    payload = excluded.payload
  returning * into snapshot;
  return next snapshot;
end;
$$;

revoke all on function public.record_engine_snapshot(uuid, text, text, text, text, text, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_engine_snapshot(uuid, text, text, text, text, text, bigint, text, jsonb) to service_role;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists demo_accounts_touch_updated_at on public.demo_accounts;
create trigger demo_accounts_touch_updated_at
before update on public.demo_accounts
for each row execute function public.touch_updated_at();
