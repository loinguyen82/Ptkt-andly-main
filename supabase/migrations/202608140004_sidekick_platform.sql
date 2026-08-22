-- Independent AI Sidekick platform state.
-- The Pages/Worker layer authenticates the Supabase user and calls the RPCs
-- with service_role. Client roles receive no direct table access.

create extension if not exists pgcrypto;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  external_key text not null check (char_length(external_key) between 1 and 160),
  name text not null default 'SpiderTrend Workspace' check (char_length(name) between 1 and 120),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, external_key)
);

create table if not exists public.ai_user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 160),
  scope text not null check (scope in ('WORKSPACE', 'CHART')),
  chart_symbol text check (chart_symbol is null or chart_symbol ~ '^[A-Z0-9_]{2,40}$'),
  chart_timeframe text check (chart_timeframe is null or char_length(chart_timeframe) between 1 and 12),
  title text not null default 'Sidekick conversation' check (char_length(title) between 1 and 160),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, external_id)
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 160),
  role text not null check (role in ('user', 'assistant', 'tool', 'system')),
  content text not null check (char_length(content) between 1 and 24000),
  context jsonb not null default '{}'::jsonb,
  structured_response jsonb,
  token_usage jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, external_id)
);

create table if not exists public.ai_agent_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 160),
  agent text not null check (agent in ('ORCHESTRATOR', 'CHART_ANALYSIS', 'TECHNICAL', 'SCANNER', 'STRATEGY', 'BACKTEST', 'INDICATOR_BUILDER', 'ALERT', 'RESEARCH', 'PORTFOLIO')),
  status text not null check (status in ('QUEUED', 'PLANNING', 'EXECUTING_TOOLS', 'WAITING_CONFIRMATION', 'REASONING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  model text not null check (char_length(model) between 1 and 80),
  response jsonb,
  error_code text,
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz,
  unique (owner_id, external_id)
);

create table if not exists public.ai_tool_calls (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references public.ai_agent_runs(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 160),
  tool_name text not null check (char_length(tool_name) between 1 and 120),
  permission text not null check (permission in ('READ', 'SAFE_WRITE', 'DEMO_WRITE', 'HIGH_RISK')),
  arguments jsonb not null default '{}'::jsonb,
  result jsonb,
  status text not null check (status in ('STARTED', 'COMPLETED', 'FAILED')),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, external_id)
);

create table if not exists public.ai_action_previews (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid references public.ai_agent_runs(id) on delete set null,
  external_id text not null check (char_length(external_id) between 1 and 160),
  action_type text not null check (char_length(action_type) between 1 and 80),
  permission text not null check (permission in ('SAFE_WRITE', 'DEMO_WRITE')),
  payload jsonb not null,
  evidence_ids jsonb not null default '[]'::jsonb,
  status text not null default 'PENDING' check (status in ('PENDING', 'CONFIRMED', 'REJECTED', 'EXPIRED')),
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, external_id)
);

create table if not exists public.watchlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, workspace_id, name)
);

create table if not exists public.watchlist_items (
  id uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null references public.watchlists(id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9_]{2,40}$'),
  position integer not null default 0 check (position >= 0),
  unique (watchlist_id, symbol)
);

create table if not exists public.scanners (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  definition jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.scanner_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  scanner_id uuid references public.scanners(id) on delete set null,
  definition jsonb not null,
  status text not null check (status in ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  progress integer not null default 0 check (progress between 0 and 100),
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.scanner_results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.scanner_runs(id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9_]{2,40}$'),
  timeframe text not null check (char_length(timeframe) between 1 and 12),
  score numeric,
  result jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (run_id, symbol, timeframe)
);

create table if not exists public.strategies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.strategy_versions (
  id uuid primary key default gen_random_uuid(),
  strategy_id uuid not null references public.strategies(id) on delete cascade,
  version integer not null check (version > 0),
  definition jsonb not null,
  compiled_hash text,
  created_at timestamptz not null default timezone('utc', now()),
  unique (strategy_id, version)
);

create table if not exists public.backtests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  strategy_version_id uuid references public.strategy_versions(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.backtest_runs (
  id uuid primary key default gen_random_uuid(),
  backtest_id uuid not null references public.backtests(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  assumptions jsonb not null,
  metrics jsonb,
  status text not null check (status in ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.backtest_trades (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.backtest_runs(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  trade_index integer not null check (trade_index >= 0),
  trade jsonb not null,
  unique (run_id, trade_index)
);

create table if not exists public.custom_indicators (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.indicator_versions (
  id uuid primary key default gen_random_uuid(),
  indicator_id uuid not null references public.custom_indicators(id) on delete cascade,
  version integer not null check (version > 0),
  definition jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (indicator_id, version)
);

create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  definition jsonb not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'PAUSED', 'DELETED')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.alert_events (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.alerts(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  payload jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (alert_id, event_key)
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null check (char_length(endpoint) between 1 and 2_000),
  subscription jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (owner_id, endpoint)
);

create table if not exists public.portfolio_snapshots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source text not null default 'FUTURES_DEMO' check (source = 'FUTURES_DEMO'),
  payload jsonb not null,
  as_of timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists ai_conversations_workspace_idx on public.ai_conversations (owner_id, workspace_id, updated_at desc);
create index if not exists ai_messages_conversation_idx on public.ai_messages (owner_id, conversation_id, created_at asc);
create index if not exists ai_runs_conversation_idx on public.ai_agent_runs (owner_id, conversation_id, started_at desc);
create index if not exists ai_tool_calls_run_idx on public.ai_tool_calls (owner_id, run_id, created_at asc);
create index if not exists scanner_runs_owner_idx on public.scanner_runs (owner_id, created_at desc);
create index if not exists backtest_runs_owner_idx on public.backtest_runs (owner_id, created_at desc);
create index if not exists alert_events_owner_idx on public.alert_events (owner_id, created_at desc);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'workspaces', 'ai_user_profiles', 'ai_conversations', 'ai_messages', 'ai_agent_runs', 'ai_tool_calls', 'ai_action_previews',
    'watchlists', 'watchlist_items', 'scanners', 'scanner_runs', 'scanner_results', 'strategies', 'strategy_versions',
    'backtests', 'backtest_runs', 'backtest_trades', 'custom_indicators', 'indicator_versions', 'alerts', 'alert_events',
    'push_subscriptions', 'portfolio_snapshots'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from anon, authenticated', table_name);
  end loop;
end $$;

create or replace function public.sidekick_get_or_create_workspace(
  p_user_id uuid,
  p_external_key text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare workspace_id uuid;
begin
  if p_user_id is null or char_length(trim(coalesce(p_external_key, ''))) not between 1 and 160 then
    raise exception 'INVALID_WORKSPACE' using errcode = '22023';
  end if;
  insert into public.workspaces (owner_id, external_key)
  values (p_user_id, trim(p_external_key))
  on conflict (owner_id, external_key) do update set updated_at = timezone('utc', now())
  returning id into workspace_id;
  return workspace_id;
end;
$$;

create or replace function public.sidekick_upsert_ai_run(
  p_user_id uuid,
  p_workspace_key text,
  p_conversation_key text,
  p_scope text,
  p_chart_symbol text,
  p_chart_timeframe text,
  p_run_id text,
  p_agent text,
  p_status text,
  p_model text,
  p_response jsonb default null,
  p_error_code text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  workspace_id uuid;
  conversation_id uuid;
  run_uuid uuid;
begin
  workspace_id := public.sidekick_get_or_create_workspace(p_user_id, p_workspace_key);
  insert into public.ai_conversations (owner_id, workspace_id, external_id, scope, chart_symbol, chart_timeframe)
  values (p_user_id, workspace_id, trim(p_conversation_key), p_scope, nullif(trim(p_chart_symbol), ''), nullif(trim(p_chart_timeframe), ''))
  on conflict (owner_id, external_id) do update set updated_at = timezone('utc', now())
  returning id into conversation_id;
  insert into public.ai_agent_runs (owner_id, workspace_id, conversation_id, external_id, agent, status, model, response, error_code, completed_at)
  values (p_user_id, workspace_id, conversation_id, trim(p_run_id), p_agent, p_status, trim(p_model), p_response, p_error_code, case when p_status in ('COMPLETED', 'FAILED', 'CANCELLED') then timezone('utc', now()) else null end)
  on conflict (owner_id, external_id) do update set
    agent = excluded.agent,
    status = excluded.status,
    model = excluded.model,
    response = excluded.response,
    error_code = excluded.error_code,
    completed_at = excluded.completed_at;
  select id into run_uuid from public.ai_agent_runs where owner_id = p_user_id and external_id = trim(p_run_id);
  return run_uuid;
end;
$$;

create or replace function public.sidekick_append_ai_message(
  p_user_id uuid,
  p_workspace_key text,
  p_conversation_key text,
  p_scope text,
  p_chart_symbol text,
  p_chart_timeframe text,
  p_message_id text,
  p_role text,
  p_content text,
  p_context jsonb default '{}'::jsonb,
  p_structured_response jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  workspace_id uuid;
  conversation_id uuid;
  message_uuid uuid;
begin
  workspace_id := public.sidekick_get_or_create_workspace(p_user_id, p_workspace_key);
  insert into public.ai_conversations (owner_id, workspace_id, external_id, scope, chart_symbol, chart_timeframe)
  values (p_user_id, workspace_id, trim(p_conversation_key), p_scope, nullif(trim(p_chart_symbol), ''), nullif(trim(p_chart_timeframe), ''))
  on conflict (owner_id, external_id) do update set updated_at = timezone('utc', now())
  returning id into conversation_id;
  insert into public.ai_messages (owner_id, conversation_id, external_id, role, content, context, structured_response)
  values (p_user_id, conversation_id, trim(p_message_id), p_role, trim(p_content), coalesce(p_context, '{}'::jsonb), p_structured_response)
  on conflict (owner_id, external_id) do update set content = excluded.content, context = excluded.context, structured_response = excluded.structured_response;
  select id into message_uuid from public.ai_messages where owner_id = p_user_id and external_id = trim(p_message_id);
  return message_uuid;
end;
$$;

create or replace function public.sidekick_append_ai_tool_call(
  p_user_id uuid,
  p_run_id text,
  p_call_id text,
  p_tool_name text,
  p_permission text,
  p_arguments jsonb default '{}'::jsonb,
  p_result jsonb default null,
  p_status text default 'STARTED',
  p_latency_ms integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  run_uuid uuid;
  call_uuid uuid;
begin
  select id into run_uuid from public.ai_agent_runs where owner_id = p_user_id and external_id = trim(p_run_id);
  if run_uuid is null then raise exception 'AI_RUN_NOT_FOUND' using errcode = '22023'; end if;
  insert into public.ai_tool_calls (owner_id, run_id, external_id, tool_name, permission, arguments, result, status, latency_ms)
  values (p_user_id, run_uuid, trim(p_call_id), trim(p_tool_name), p_permission, coalesce(p_arguments, '{}'::jsonb), p_result, p_status, p_latency_ms)
  on conflict (owner_id, external_id) do update set
    result = excluded.result,
    status = excluded.status,
    latency_ms = excluded.latency_ms;
  select id into call_uuid from public.ai_tool_calls where owner_id = p_user_id and external_id = trim(p_call_id);
  return call_uuid;
end;
$$;

create or replace function public.sidekick_upsert_ai_action_preview(
  p_user_id uuid,
  p_run_id text,
  p_action_id text,
  p_action_type text,
  p_permission text,
  p_payload jsonb,
  p_evidence_ids jsonb default '[]'::jsonb,
  p_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  run_uuid uuid;
  action_uuid uuid;
begin
  if p_user_id is null or char_length(trim(coalesce(p_run_id, ''))) not between 1 and 160
    or char_length(trim(coalesce(p_action_id, ''))) not between 1 and 160
    or p_action_type is null or p_permission not in ('SAFE_WRITE', 'DEMO_WRITE')
    or p_payload is null or p_expires_at is null then
    raise exception 'INVALID_ACTION_PREVIEW' using errcode = '22023';
  end if;
  select id into run_uuid
    from public.ai_agent_runs
   where owner_id = p_user_id and external_id = trim(p_run_id);
  if run_uuid is null then raise exception 'AI_RUN_NOT_FOUND' using errcode = '22023'; end if;
  insert into public.ai_action_previews (owner_id, run_id, external_id, action_type, permission, payload, evidence_ids, status, expires_at)
  values (p_user_id, run_uuid, trim(p_action_id), trim(p_action_type), p_permission, p_payload, coalesce(p_evidence_ids, '[]'::jsonb), 'PENDING', p_expires_at)
  on conflict (owner_id, external_id) do update set
    run_id = excluded.run_id,
    action_type = excluded.action_type,
    permission = excluded.permission,
    payload = excluded.payload,
    evidence_ids = excluded.evidence_ids,
    expires_at = excluded.expires_at,
    status = case when public.ai_action_previews.status in ('CONFIRMED', 'REJECTED') then public.ai_action_previews.status else 'PENDING' end,
    confirmed_at = case when public.ai_action_previews.status in ('CONFIRMED', 'REJECTED') then public.ai_action_previews.confirmed_at else null end;
  select id into action_uuid
    from public.ai_action_previews
   where owner_id = p_user_id and external_id = trim(p_action_id);
  return action_uuid;
end;
$$;

create or replace function public.sidekick_decide_ai_action(
  p_user_id uuid,
  p_action_id text,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  action_row public.ai_action_previews%rowtype;
  next_status text;
begin
  if p_user_id is null or char_length(trim(coalesce(p_action_id, ''))) not between 1 and 160
    or p_status not in ('CONFIRMED', 'REJECTED') then
    raise exception 'INVALID_ACTION_DECISION' using errcode = '22023';
  end if;
  select * into action_row
    from public.ai_action_previews
   where owner_id = p_user_id and external_id = trim(p_action_id)
   for update;
  if not found then raise exception 'AI_ACTION_NOT_FOUND' using errcode = '22023'; end if;
  if action_row.status = 'PENDING' and action_row.expires_at <= timezone('utc', now()) then
    update public.ai_action_previews
       set status = 'EXPIRED'
     where id = action_row.id;
    action_row.status := 'EXPIRED';
  end if;
  if action_row.status = 'PENDING' then
    next_status := p_status;
    update public.ai_action_previews
       set status = next_status,
           confirmed_at = timezone('utc', now())
     where id = action_row.id
     returning * into action_row;
  end if;
  return jsonb_build_object(
    'actionId', action_row.external_id,
    'status', action_row.status,
    'expiresAt', extract(epoch from action_row.expires_at) * 1000
  );
end;
$$;

create or replace function public.sidekick_get_ai_action_preview(
  p_user_id uuid,
  p_run_id text,
  p_action_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  action_row public.ai_action_previews%rowtype;
begin
  select ap.* into action_row
    from public.ai_action_previews ap
    join public.ai_agent_runs ar on ar.id = ap.run_id
   where ap.owner_id = p_user_id
     and ar.owner_id = p_user_id
     and ar.external_id = trim(p_run_id)
     and ap.external_id = trim(p_action_id);
  if not found then return null; end if;
  if action_row.status = 'PENDING' and action_row.expires_at <= timezone('utc', now()) then
    update public.ai_action_previews
       set status = 'EXPIRED'
     where id = action_row.id;
    action_row.status := 'EXPIRED';
  end if;
  return jsonb_build_object(
    'runId', trim(p_run_id),
    'status', action_row.status,
    'action', jsonb_build_object(
      'id', action_row.external_id,
      'type', action_row.action_type,
      'permission', action_row.permission,
      'payload', action_row.payload,
      'evidenceIds', action_row.evidence_ids,
      'expiresAt', extract(epoch from action_row.expires_at) * 1000,
      'requiresConfirmation', true
    )
  );
end;
$$;

revoke all on function public.sidekick_get_or_create_workspace(uuid, text) from public, anon, authenticated;
revoke all on function public.sidekick_upsert_ai_run(uuid, text, text, text, text, text, text, text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.sidekick_append_ai_message(uuid, text, text, text, text, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.sidekick_append_ai_tool_call(uuid, text, text, text, text, jsonb, jsonb, text, integer) from public, anon, authenticated;
revoke all on function public.sidekick_upsert_ai_action_preview(uuid, text, text, text, text, jsonb, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.sidekick_decide_ai_action(uuid, text, text) from public, anon, authenticated;
revoke all on function public.sidekick_get_ai_action_preview(uuid, text, text) from public, anon, authenticated;
grant execute on function public.sidekick_get_or_create_workspace(uuid, text) to service_role;
grant execute on function public.sidekick_upsert_ai_run(uuid, text, text, text, text, text, text, text, text, text, jsonb, text) to service_role;
grant execute on function public.sidekick_append_ai_message(uuid, text, text, text, text, text, text, text, text, jsonb, jsonb) to service_role;
grant execute on function public.sidekick_append_ai_tool_call(uuid, text, text, text, text, jsonb, jsonb, text, integer) to service_role;
grant execute on function public.sidekick_upsert_ai_action_preview(uuid, text, text, text, text, jsonb, jsonb, timestamptz) to service_role;
grant execute on function public.sidekick_decide_ai_action(uuid, text, text) to service_role;
grant execute on function public.sidekick_get_ai_action_preview(uuid, text, text) to service_role;

drop trigger if exists workspaces_touch_updated_at on public.workspaces;
create trigger workspaces_touch_updated_at before update on public.workspaces for each row execute function public.touch_updated_at();
drop trigger if exists ai_user_profiles_touch_updated_at on public.ai_user_profiles;
create trigger ai_user_profiles_touch_updated_at before update on public.ai_user_profiles for each row execute function public.touch_updated_at();
drop trigger if exists ai_conversations_touch_updated_at on public.ai_conversations;
create trigger ai_conversations_touch_updated_at before update on public.ai_conversations for each row execute function public.touch_updated_at();
drop trigger if exists watchlists_touch_updated_at on public.watchlists;
create trigger watchlists_touch_updated_at before update on public.watchlists for each row execute function public.touch_updated_at();
drop trigger if exists strategies_touch_updated_at on public.strategies;
create trigger strategies_touch_updated_at before update on public.strategies for each row execute function public.touch_updated_at();
drop trigger if exists custom_indicators_touch_updated_at on public.custom_indicators;
create trigger custom_indicators_touch_updated_at before update on public.custom_indicators for each row execute function public.touch_updated_at();
drop trigger if exists alerts_touch_updated_at on public.alerts;
create trigger alerts_touch_updated_at before update on public.alerts for each row execute function public.touch_updated_at();
drop trigger if exists push_subscriptions_touch_updated_at on public.push_subscriptions;
create trigger push_subscriptions_touch_updated_at before update on public.push_subscriptions for each row execute function public.touch_updated_at();
