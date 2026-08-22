-- Persist Sidekick chat per authenticated user and market. Provider/API keys
-- are deliberately not part of this schema.

create table if not exists public.sidekick_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  model text not null default 'deepseek-v4-flash' check (char_length(model) between 1 and 80),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.sidekick_chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  market_fingerprint text not null check (char_length(market_fingerprint) between 1 and 240),
  client_message_id text not null check (client_message_id ~ '^[A-Za-z0-9._:-]{8,160}$'),
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  source text check (source in ('AI', 'ENGINE')),
  model text check (model is null or char_length(model) between 1 and 80),
  client_created_at bigint not null check (client_created_at >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  unique (user_id, client_message_id)
);

create index if not exists sidekick_chat_messages_lookup_idx
  on public.sidekick_chat_messages (user_id, market_fingerprint, client_created_at desc, created_at desc);

alter table public.sidekick_preferences enable row level security;
alter table public.sidekick_chat_messages enable row level security;
revoke all on table public.sidekick_preferences, public.sidekick_chat_messages from anon, authenticated;
grant select on table public.sidekick_preferences, public.sidekick_chat_messages to authenticated;

drop policy if exists sidekick_preferences_owner_select on public.sidekick_preferences;
create policy sidekick_preferences_owner_select on public.sidekick_preferences
  for select to authenticated using (user_id = auth.uid());
drop policy if exists sidekick_chat_messages_owner_select on public.sidekick_chat_messages;
create policy sidekick_chat_messages_owner_select on public.sidekick_chat_messages
  for select to authenticated using (user_id = auth.uid());

create or replace function public.sidekick_get_state(
  p_user_id uuid,
  p_market_fingerprint text,
  p_limit integer default 40
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_model text;
  message_list jsonb;
begin
  if p_user_id is null or p_market_fingerprint is null
    or char_length(trim(p_market_fingerprint)) not between 1 and 240
    or p_limit not between 1 and 100 then
    raise exception 'INVALID_SIDEKICK_STATE_REQUEST' using errcode = '22023';
  end if;

  insert into public.sidekick_preferences (user_id) values (p_user_id)
  on conflict (user_id) do nothing;
  select model into current_model from public.sidekick_preferences where user_id = p_user_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', client_message_id, 'role', role, 'content', content,
    'source', source, 'model', model, 'createdAt', client_created_at
  ) order by client_created_at asc, created_at asc), '[]'::jsonb)
  into message_list
  from (
    select * from public.sidekick_chat_messages
    where user_id = p_user_id and market_fingerprint = trim(p_market_fingerprint)
    order by client_created_at desc, created_at desc
    limit p_limit
  ) recent;

  return jsonb_build_object('model', current_model, 'messages', message_list);
end;
$$;

create or replace function public.sidekick_save_state(
  p_user_id uuid,
  p_market_fingerprint text,
  p_model text,
  p_messages jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  entry jsonb;
  normalized_market text;
begin
  normalized_market := trim(coalesce(p_market_fingerprint, ''));
  if p_user_id is null or char_length(normalized_market) not between 1 and 240
    or char_length(trim(coalesce(p_model, ''))) not between 1 and 80
    or jsonb_typeof(p_messages) <> 'array' or jsonb_array_length(p_messages) > 40 then
    raise exception 'INVALID_SIDEKICK_STATE' using errcode = '22023';
  end if;

  insert into public.sidekick_preferences (user_id, model, updated_at)
  values (p_user_id, trim(p_model), timezone('utc', now()))
  on conflict (user_id) do update set model = excluded.model, updated_at = excluded.updated_at;

  for entry in select value from jsonb_array_elements(p_messages)
  loop
    if jsonb_typeof(entry) <> 'object'
      or coalesce(entry->>'id', '') !~ '^[A-Za-z0-9._:-]{8,160}$'
      or entry->>'role' not in ('user', 'assistant')
      or char_length(coalesce(entry->>'content', '')) not between 1 and 12000
      or (entry ? 'source' and entry->>'source' not in ('AI', 'ENGINE'))
      or (entry ? 'model' and char_length(coalesce(entry->>'model', '')) not between 1 and 80)
      or coalesce(entry->>'createdAt', '') !~ '^[0-9]+$' then
      raise exception 'INVALID_SIDEKICK_MESSAGE' using errcode = '22023';
    end if;
    insert into public.sidekick_chat_messages (
      user_id, market_fingerprint, client_message_id, role, content, source, model, client_created_at
    ) values (
      p_user_id, normalized_market, entry->>'id', entry->>'role', trim(entry->>'content'),
      nullif(entry->>'source', ''), nullif(entry->>'model', ''), (entry->>'createdAt')::bigint
    ) on conflict (user_id, client_message_id) do update set
      content = excluded.content, source = excluded.source, model = excluded.model,
      client_created_at = excluded.client_created_at;
  end loop;

  delete from public.sidekick_chat_messages
  where id in (
    select id from public.sidekick_chat_messages
    where user_id = p_user_id and market_fingerprint = normalized_market
    order by client_created_at desc, created_at desc offset 100
  );
  return public.sidekick_get_state(p_user_id, normalized_market, 40);
end;
$$;

revoke all on function public.sidekick_get_state(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.sidekick_save_state(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sidekick_get_state(uuid, text, integer) to service_role;
grant execute on function public.sidekick_save_state(uuid, text, text, jsonb) to service_role;
